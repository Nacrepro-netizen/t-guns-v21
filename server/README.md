# T-GUNS v21 — Ücretsiz Cloudflare Workers + Durable Objects Sunucusu

Bu klasör, T-GUNS v21 için **uykuya geçmeyen, düşük pingli ve kasmayan** özel multiplayer sunucusunu içerir.

- **`Matchmaker` (SQLite Durable Object):** Hızlı eşleşme (`POST /api/matchmake`), canlı açık oda listesi (`GET /api/rooms`) ve özel arkadaş odası kodu (`POST /api/rooms/private`).
- **`GameRoom` (WebSocket Hibernation Durable Object):** Her oda kendi izole sunucu örneğinde çalışır; rate-limit, O(1) ping ölçümü, `pvp_hit` çift hasar koruması ve otomatik TDM takım dengeleme içerir.

## 30 Saniyede Ücretsiz Kurulum (Cloudflare Dashboard)

1. [Cloudflare Dashboard](https://dash.cloudflare.com) → **Workers & Pages** → **Create** butonuna tıklayın.
2. **Import a repository** seçeneğini seçip GitHub hesabınızdan `Nacrepro-netizen/t-guns-v21` deposunu bağlayın.
3. **Root directory** (kök dizin) alanına `server` yazın ve **Save and Deploy** deyin.
4. Cloudflare size `https://tguns-v21-server.<hesap-adiniz>.workers.dev` şeklinde bir adres verecektir.
5. Oyunda **🌐 Multiplayer → ⚙️ Sunucu & Performans** sekmesini açıp bu adresi `wss://tguns-v21-server.<hesap-adiniz>.workers.dev` biçiminde kaydedin!

### Alternatif: Doğrudan Link ile Bağlama

```text
https://nacrepro-netizen.github.io/t-guns-v21/?server=wss://tguns-v21-server.<hesap-adiniz>.workers.dev
```

*(Özel sunucu bağlanmasa bile oyun varsayılan olarak ücretsiz, 7/24 açık Bulut WSS altyapısı ile otomatik eşleşme ve arkadaş odası özelliklerini anında çalıştırır.)*
