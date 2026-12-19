"""IMAP klasör adları için değiştirilmiş UTF-7 (RFC 3501 §5.1.3)."""
import base64


def coz(s: str) -> str:
    out, i = [], 0
    while i < len(s):
        c = s[i]
        if c == "&":
            j = s.find("-", i)
            if j == -1:
                out.append(s[i:])
                break
            if j == i + 1:
                out.append("&")
            else:
                b = s[i + 1 : j].replace(",", "/")
                b += "=" * (-len(b) % 4)
                try:
                    out.append(base64.b64decode(b).decode("utf-16-be"))
                except Exception:
                    out.append(s[i : j + 1])
            i = j + 1
        else:
            out.append(c)
            i += 1
    return "".join(out)


def kodla(s: str) -> str:
    out, buf = [], []

    def bosalt():
        if buf:
            b = base64.b64encode("".join(buf).encode("utf-16-be")).decode().rstrip("=")
            out.append("&" + b.replace("/", ",") + "-")
            buf.clear()

    for c in s:
        if 0x20 <= ord(c) <= 0x7E:
            bosalt()
            out.append("&-" if c == "&" else c)
        else:
            buf.append(c)
    bosalt()
    return "".join(out)
