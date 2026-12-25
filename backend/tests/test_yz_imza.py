"""Gemini 3 araç çağrılarındaki thought_signature bir sonraki istekte geri gönderilmeli (yoksa 400)."""
from openai.types.chat import ChatCompletion

from lepusposta.yz import saglayici


def _yanit(cagri_ek: dict) -> ChatCompletion:
    return ChatCompletion.model_validate({
        "id": "x", "object": "chat.completion", "created": 0, "model": "gemini-3.1-flash-lite",
        "choices": [{"index": 0, "finish_reason": "tool_calls", "message": {
            "role": "assistant", "content": None,
            "tool_calls": [{"id": "c1", "type": "function", "function": {"name": "posta_ara", "arguments": '{"sorgu": "fatura"}'},
                            **cagri_ek}]}}],
        "usage": {"prompt_tokens": 10, "completion_tokens": 5, "total_tokens": 15}})


class _Sahte:
    def __init__(self, yanitlar):
        self.yanitlar, self.istekler = list(yanitlar), []
        self.chat = self
        self.completions = self

    def create(self, **istek):
        import copy
        self.istekler.append(copy.deepcopy(istek))
        return self.yanitlar.pop(0)


def _konusma(yanitlar):
    k = saglayici.OpenAIKonusma({"saglayici": "gemini", "model": "gemini-3.1-flash-lite", "anahtar": "x"}, "sistem",
                                [saglayici.Arac("posta_ara", "Posta arar", {"type": "object", "properties": {"sorgu": {"type": "string"}}})], 1000)
    k.istemci = _Sahte(yanitlar)
    return k


def test_imza_geri_gonderilir():
    imza = {"extra_content": {"google": {"thought_signature": "SIG-123"}}}
    son = ChatCompletion.model_validate({"id": "y", "object": "chat.completion", "created": 0, "model": "m",
                                         "choices": [{"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": "Bitti"}}]})
    k = _konusma([_yanit(imza), son])
    k.kullanici("Faturaları bul")
    y = k.adim()
    assert [c.ad for c in y.cagrilar] == ["posta_ara"] and y.cagrilar[0].girdi == {"sorgu": "fatura"}
    k.arac_sonuclari([("c1", "3 posta", False)])
    assert k.adim().metin == "Bitti"
    giden = k.istemci.istekler[1]["messages"]
    asistan = next(m for m in giden if m["role"] == "assistant")
    assert asistan["tool_calls"][0]["extra_content"] == {"google": {"thought_signature": "SIG-123"}}
    assert asistan["tool_calls"][0]["function"] == {"name": "posta_ara", "arguments": '{"sorgu": "fatura"}'}


def test_imzasiz_saglayicida_fazla_alan_yok():
    k = _konusma([_yanit({})])
    k.kullanici("x")
    k.adim()
    cagri = k.mesajlar[-1]["tool_calls"][0]
    assert set(cagri) == {"id", "type", "function"}
