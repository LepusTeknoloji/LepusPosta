"""Testler gerçek PostgreSQL ister: LEPUSPOSTA_TEST_DB (her oturumda şema sıfırlanır).
Posta sunucusu yerine sahte IMAP/SMTP kullanılır."""
import contextlib
from datetime import date, datetime
import os
import re
import tempfile

import pytest

TEST_DB = os.environ.get("LEPUSPOSTA_TEST_DB")
if not TEST_DB:
    pytest.exit("LEPUSPOSTA_TEST_DB tanımlı değil (ör. postgresql://postgres@/lepusposta_test?host=/tmp/pgsock&port=55432)")
os.environ["LEPUSPOSTA_DB"] = TEST_DB
os.environ["LEPUSPOSTA_VERI"] = tempfile.mkdtemp(prefix="lepusposta-test-")
os.environ["LEPUSPOSTA_FRONTEND"] = "/yok"

import psycopg  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from lepusposta import db  # noqa: E402
from lepusposta.posta import istemci  # noqa: E402

SIFRE = "dogru-sifre"


class SahteSunucu:
    """Hesap başına kutular: {email: {klasör: {uid: [kimden, konu, bayraklar]}}}"""

    def __init__(self):
        self.kutular = {}
        self.giden = []

    def kutu(self, email):
        return self.kutular.setdefault(email, {"INBOX": {}, "INBOX.Sent": {}, "INBOX.Trash": {}, "INBOX.Drafts": {}})


SUNUCU = SahteSunucu()


class SahteImap:
    literal = None
    capabilities = ("IMAP4REV1", "UIDPLUS", "MOVE")

    def __init__(self, email):
        self.k = SUNUCU.kutu(email)
        self.secili = None

    def select(self, k, readonly=False):
        self.secili = k.strip('"')
        return ("OK", [b"1"]) if self.secili in self.k else ("NO", [b""])

    def response(self, ad):
        return ad, [b"777"]

    def list(self):
        bay = {"INBOX.Sent": "\\Sent ", "INBOX.Trash": "\\Trash ", "INBOX.Drafts": "\\Drafts "}
        return "OK", [f'({bay.get(k, "")}\\HasNoChildren) "." "{k}"'.encode() for k in self.k]

    def create(self, k):
        self.k[k.strip('"')] = {}
        return "OK", [b""]

    def subscribe(self, k):
        return "OK", [b""]

    def status(self, k, _):
        n = sum(1 for v in self.k["INBOX"].values() if "\\Seen" not in v[2])
        return "OK", [f"INBOX (UNSEEN {n})".encode()]

    def append(self, k, bayrak, tarih, raw):
        import email
        kutu = self.k[k.strip('"')]
        m = email.message_from_bytes(raw)
        kutu[max(kutu, default=0) + 1] = [m.get("From", "ben"), m.get("Subject", "gönderilen"),
                                          set(re.findall(r"[\\$\w]+", bayrak)), raw]
        return "OK", [b""]

    def uid(self, cmd, *a):
        kutu = self.k[self.secili]
        if cmd == "SEARCH":
            a = list(a)
            lit, self.literal = self.literal, None
            if a[:2] == ["CHARSET", "UTF-8"]:
                a = a[2:]
            uidler = sorted(kutu)
            if a and a[0] == "UID":
                lo = int(a[1].split(":")[0])
                uidler = [u for u in uidler if u >= lo] or ([max(kutu)] if kutu else [])
                a = a[2:]
            if a and a[0] == "ALL":
                a = a[1:]
            if a and a[0] == "BEFORE":            # Date başlığına göre (yoksa bugün gelmiş sayılır)
                from email.utils import parsedate_to_datetime
                sinir = datetime.strptime(a[1], "%d-%b-%Y").date()

                def gun(u):
                    mm = re.search(rb"(?mi)^Date: (.*)$", kutu[u][3]) if len(kutu[u]) > 3 else None
                    return parsedate_to_datetime(mm.group(1).decode().strip()).date() if mm else date.today()
                uidler = [u for u in uidler if gun(u) < sinir]
                a = a[2:]
            for bay, olmamali in (("UNFLAGGED", "\\Flagged"), ("UNDELETED", "\\Deleted")):
                if a and a[0] == bay:
                    uidler = [u for u in uidler if olmamali not in kutu[u][2]]
                    a = a[1:]
            if a and a[0] == "KEYWORD":
                uidler = [u for u in uidler if a[1] in kutu[u][2]]
                a = a[2:]
            if a:
                alan, deger = a[0], (a[1].strip('"') if len(a) > 1 else lit.decode())
                i = {"FROM": 0, "SUBJECT": 1}.get(alan)
                uidler = [u for u in uidler
                          if deger.lower() in (kutu[u][i] if i is not None else " ".join(kutu[u][:2])).lower()]
            return "OK", [" ".join(map(str, uidler)).encode()]
        uidler = [int(x) for x in str(a[0]).split(",")]
        if cmd == "STORE":
            for u in uidler:
                if u in kutu:
                    (kutu[u][2].update if a[1].startswith("+") else kutu[u][2].difference_update)(
                        re.findall(r"[\\$\w]+", a[2]))
            return "OK", [b""]
        if cmd == "MOVE":
            hedef = self.k[a[1].strip('"')]
            for u in uidler:
                hedef[u] = kutu.pop(u)
            return "OK", [b""]
        if cmd == "EXPUNGE":
            for u in uidler:
                if u in kutu and "\\Deleted" in kutu[u][2]:
                    del kutu[u]
            return "OK", [b""]
        if cmd == "FETCH" and "BODY[]" in a[1] or cmd == "FETCH" and "BODY.PEEK[]" in a[1]:
            veri = []
            for u in uidler:
                if u in kutu:
                    raw = kutu[u][3] if len(kutu[u]) > 3 else f"From: {kutu[u][0]}\r\nSubject: {kutu[u][1]}\r\n\r\n".encode()
                    veri += [(f'{u} (UID {u} FLAGS ({" ".join(sorted(kutu[u][2]))}) BODY[] {{{len(raw)}}}'.encode(), raw), b")"]
            return "OK", veri
        if cmd == "FETCH" and "BODY.PEEK[TEXT]" in a[1]:
            n = int(re.search(r"<0\.(\d+)>", a[1]).group(1))
            veri = []
            for u in uidler:
                if u in kutu and len(kutu[u]) > 3:
                    govde = kutu[u][3].replace(b"\r\n", b"\n").split(b"\n\n", 1)[-1][:n]
                    veri += [(f"{u} (UID {u} BODY[TEXT]<0> {{{len(govde)}}}".encode(), govde), b")"]
            return "OK", veri
        if cmd == "FETCH":
            veri = []
            for u in uidler:
                if u in kutu:
                    kimden, konu, bay = kutu[u][:3]
                    ek = b""
                    if len(kutu[u]) > 3:
                        ust = kutu[u][3].replace(b"\r\n", b"\n").split(b"\n\n", 1)[0]
                        ek = b"".join(x + b"\r\n" for x in re.findall(rb"(?mi)^content-(?:type|transfer-encoding):.*(?:\n[ \t].*)*", ust))
                    baslik = f"From: {kimden}\r\nSubject: {konu}\r\n".encode() + ek + b"\r\n"
                    meta = (f'{u} (UID {u} FLAGS ({" ".join(sorted(bay))}) RFC822.SIZE 10 BODYSTRUCTURE ("text" "plain") '
                            f"BODY[HEADER.FIELDS (FROM TO SUBJECT DATE)] {{{len(baslik)}}}").encode()
                    veri += [(meta, baslik), b")"]
            return "OK", veri
        raise NotImplementedError(cmd)

    def expunge(self):
        return "OK", [b""]


@contextlib.contextmanager
def sahte_imap(h):
    if h.get("sifre") != SIFRE:
        raise istemci.PostaHatasi(f"{h['email']}: IMAP girişi başarısız (AUTHENTICATIONFAILED)")
    yield SahteImap(h["email"])


@pytest.fixture(scope="session", autouse=True)
def veritabani():
    with psycopg.connect(TEST_DB, autocommit=True) as c:
        c.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public;")
    db.goc()
    with db.baglanti() as c:
        fid = c.execute("INSERT INTO firmalar (ad) VALUES ('Lepus') RETURNING id").fetchone()["id"]
        for alan in ("example.com", "example.org"):
            c.execute("INSERT INTO alan_adlari (firma_id, alan, imap_host, smtp_host) VALUES (%s,%s,%s,%s)",
                      (fid, alan, "mail." + alan, "mail." + alan))
    yield
    db.kapat()


@pytest.fixture(autouse=True)
def sahte_posta(monkeypatch):
    monkeypatch.setattr(istemci, "imap", sahte_imap)
    monkeypatch.setattr(istemci, "smtp_gonder", lambda h, msg: SUNUCU.giden.append((h["email"], msg)))

    def dene(h):
        with sahte_imap(h):
            pass
    monkeypatch.setattr(istemci, "dene", dene)
    istemci._klasor_onbellek.clear()


@pytest.fixture(scope="session")
def uygulama():
    from lepusposta.ana import app
    return app


def istemci_ac(uygulama, email, sifre=SIFRE, yonetici=False):
    c = TestClient(uygulama)
    c.headers["X-LP"] = "1"
    r = c.post("/api/giris", json={"email": email, "sifre": sifre})
    assert r.status_code == 200, r.text
    if yonetici:
        db.calistir("UPDATE kullanicilar SET rol='yonetici' WHERE email=%s", (email,))
    return c
