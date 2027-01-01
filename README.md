# T-GUNS v21 — Online Multiplayer FPS

**Canlı Oyun Sitesi:** https://nacrepro-netizen.github.io/t-guns-v21/

## Özellikler

- **⚡ Hızlı Eşleşme (Matchmaking):** **Herkes Tek (FFA)** veya **Takım Savaşı (TDM)** modunu seçip tek tıkla boş yeri olan açık maça otomatik katılabilir, canlı açık oda listesini görebilirsin.
- **👥 Arkadaşla Özel Oda:** Kısa oda kodu (`TG-XXXX`) oluşturup tek tıkla davet linki (`https://nacrepro-netizen.github.io/t-guns-v21/?room=tg-xxxx`) paylaşabilir, kişi limitini (2–16) ve botları ayarlayabilirsin.
- **⚡ Kasma Önleyici Netcode:** Yapay ping gecikmesi kaldırıldı, değişiklik bazlı (delta) ve sıkıştırılmış paket formatı, O(1) ping ölçümü, bot çarpışma önbelleği (AABB cache) ve insan/bot slot ayrımı eklendi.
- **☁️ Anında 7/24 Ücretsiz Sunucu:** Varsayılan olarak ücretsiz, kayıt gerektirmeyen bulut WSS sunucusu (**EMQX Cloud WSS** + otomatik yedek **HiveMQ Cloud WSS**) ile kutudan çıktığı gibi çalışır.
- **🚀 İsteğe Bağlı Kendi Cloudflare Workers Sunucun:** [server/](server/) klasöründeki **Cloudflare Workers + SQLite Durable Objects** (`Matchmaker` + `GameRoom`) sunucusunu ücretsiz deploy edip oyundaki **🌐 Multiplayer → ⚙️ Sunucu & Performans** sekmesinden bağlayabilirsin.

## Kendi Cloudflare Workers Sunucunu Kurma

1. [Cloudflare Dashboard](https://dash.cloudflare.com) → **Workers & Pages → Create → Import a repository**.
2. `Nacrepro-netizen/t-guns-v21` deposunu seç, **Root directory** alanına `server` yaz ve deploy et.
3. Verilen `wss://<worker-adi>.workers.dev` adresini oyundaki **⚙️ Sunucu & Performans** sekmesine yapıştır veya linkle paylaş:
   `https://nacrepro-netizen.github.io/t-guns-v21/?server=wss://<worker-adi>.workers.dev`

Detaylar için [server/README.md](server/README.md).
