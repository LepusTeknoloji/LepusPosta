"""Giden ileti oluşturma: düz metin + HTML (multipart/alternative), gövde içi resimler (cid), ekler.
Web gönderimi, taslak kaydı ve ajan onayları aynı yoldan geçer."""
import base64
import binascii
import html as htmlmod
import re
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid
from html.parser import HTMLParser

_VERI_RESIM = re.compile(r"""src=(["'])data:(image/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)\1""", re.I)
_BLOK = {"p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "table", "blockquote", "ul", "ol", "pre", "hr"}


class _Metinlestir(HTMLParser):
    """HTML → okunur düz metin (alternatif gövde ve yapay zekâya gidecek metin için)."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.p, self.atla, self.alinti, self.liste = [], 0, 0, []

    def handle_starttag(self, tag, attrs):
        if tag in ("style", "script", "head", "title"):
            self.atla += 1
        elif tag == "br":
            self.p.append("\n")
        elif tag == "blockquote":
            self.alinti += 1
            self.p.append("\n")
        elif tag in ("ul", "ol"):
            self.liste.append([tag, 0])
        elif tag == "li":
            if self.liste and self.liste[-1][0] == "ol":
                self.liste[-1][1] += 1
                self.p.append(f"\n{'  ' * (len(self.liste) - 1)}{self.liste[-1][1]}. ")
            else:
                self.p.append(f"\n{'  ' * max(len(self.liste) - 1, 0)}• ")
        elif tag in ("td", "th"):
            self.p.append("\t")
        elif tag == "img":
            alt = dict(attrs).get("alt")
            if alt:
                self.p.append(f"[{alt}]")
        elif tag in _BLOK:
            self.p.append("\n")
        if tag == "a":
            self._href = dict(attrs).get("href")

    def handle_endtag(self, tag):
        if tag in ("style", "script", "head", "title"):
            self.atla = max(self.atla - 1, 0)
        elif tag == "blockquote":
            self.alinti = max(self.alinti - 1, 0)
            self.p.append("\n")
        elif tag in ("ul", "ol"):
            if self.liste:
                self.liste.pop()
            self.p.append("\n")
        elif tag == "a":
            href = getattr(self, "_href", None)
            if href and href.startswith(("http", "mailto:")) and href.removeprefix("mailto:") not in "".join(self.p[-3:]):
                self.p.append(f" <{href}>")
            self._href = None
        elif tag in _BLOK:
            self.p.append("\n")

    def handle_data(self, data):
        if self.atla:
            return
        data = re.sub(r"\s+", " ", data)
        if self.alinti:
            data = data.replace("\n", "\n" + "> " * self.alinti)
            if not self.p or self.p[-1].endswith("\n"):
                data = "> " * self.alinti + data.lstrip()
        self.p.append(data)


def html_metin(html: str) -> str:
    c = _Metinlestir()
    c.feed(html or "")
    c.close()
    metin = "".join(c.p)
    metin = "\n".join(s.rstrip() for s in metin.splitlines())
    return re.sub(r"\n{3,}", "\n\n", metin).strip()


def metin_html(metin: str) -> str:
    """Düz metni güvenli HTML paragraflarına çevirir (imza, alıntı için)."""
    return "<br>".join(htmlmod.escape(s) for s in (metin or "").splitlines())


def govde_ic(html: str) -> str:
    """Tam HTML belgesinden yalnız <body> içi; stil ve betikler atılır (alıntılamak için)."""
    m = re.search(r"<body[^>]*>(.*)</body>", html or "", re.S | re.I)
    ic = m.group(1) if m else (html or "")
    return re.sub(r"<(script|style|head)[^>]*>.*?</\1>", "", ic, flags=re.S | re.I)


def ileti_olustur(h: dict, kime: str, konu: str, govde: str = "", html: str = "", cc: str = "", bcc: str = "",
                  in_reply_to: str = "", references: str = "", ekler: list[tuple[str, str, bytes]] = (),
                  taslak: bool = False) -> EmailMessage:
    """html doluysa çok parçalı (düz + HTML) ileti; gövdedeki data: resimleri gömülü (cid) parçaya dönüşür."""
    msg = EmailMessage()
    msg["From"] = formataddr((h["ad"], h["email"]))
    if kime.strip() or not taslak:
        msg["To"] = kime
    if cc.strip():
        msg["Cc"] = cc
    if bcc.strip():
        msg["Bcc"] = bcc
    msg["Subject"] = konu
    msg["Date"] = formatdate(localtime=True)
    alan = h["email"].split("@")[-1]
    msg["Message-ID"] = make_msgid(domain=alan)
    if in_reply_to:
        msg["In-Reply-To"] = in_reply_to
        msg["References"] = references or in_reply_to
    if html.strip():
        gomulu = []

        def cid_yap(m):
            try:
                veri = base64.b64decode(re.sub(r"\s", "", m.group(3)), validate=True)
            except (binascii.Error, ValueError):
                return m.group(0)
            cid = make_msgid(domain=alan)
            gomulu.append((cid, m.group(2).lower(), veri))
            return f'src="cid:{cid[1:-1]}"'

        html = _VERI_RESIM.sub(cid_yap, html)
        msg.set_content(govde.strip() and govde or html_metin(html) or " ")
        tam = ("<!DOCTYPE html><html><head><meta charset=\"utf-8\"></head>"
               "<body style=\"font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5\">"
               f"{html}</body></html>")
        msg.add_alternative(tam, subtype="html")
        if gomulu:
            html_parca = msg.get_payload()[1]
            for cid, tur, veri in gomulu:
                ana, _, alt = tur.partition("/")
                html_parca.add_related(veri, maintype=ana, subtype=alt, cid=cid)
    else:
        msg.set_content(govde)
    for ad, tur, veri in ekler:
        ana, _, alt = (tur or "application/octet-stream").partition("/")
        msg.add_attachment(veri, maintype=ana, subtype=alt or "octet-stream", filename=ad)
    return msg
