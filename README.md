# 🔨🎬 Gacı Avı — TikTok Açık Arttırma Oyunu

Ortak monitörde (TV / PC / Discord yayını) gerçek **TikTok Keşfet** videolarını izlerken, herkesin kendi telefonundan **Vercel + Supabase** üzerinden anında bağlanıp **5 slot** ve **20₺ bütçe** ile açık arttırmaya girdiği parti oyunu!

---

## Kurulum & Yayına Alma (GitHub + Vercel + Supabase)

### 1. GitHub'a Pushla
Bu repoda `.gitignore` dosyası `.env.local` ve `node_modules/` klasörlerini otomatik olarak hariç tutar; gizli anahtarların GitHub'a gitmez.
```bash
git add .
git commit -m "Gacı Avı Vercel + Supabase sürümü"
git remote add origin https://github.com/<KULLANICI_ADIN>/<REPO_ADIN>.git
git push -u origin main
```

### 2. Vercel'e Ekle
1. [Vercel Dashboard](https://vercel.com/new) üzerinden GitHub reponu **Import** et.
2. **Environment Variables** bölümüne şu 2 değişkeni ekle (Production & Preview):
   - `SUPABASE_URL` → `https://eiskszfbztggkezxrpph.supabase.co`
   - `SUPABASE_SERVICE_ROLE_KEY` → Supabase `service_role` anahtarın (yereldeki `.env.local` içinde mevcuttur)
3. **Deploy** butonuna bas. Sana `https://gaciavi-xxxx.vercel.app` gibi kalıcı ve çok hızlı bir link verecek!

*(İlk oyunda oyun verileri ve kırpılmış TikTok kapakları için gerekli `gaciavi-state` ve `gaciavi-thumbs` Storage alanları Supabase'de otomatik olarak oluşturulur.)*

### 3. Chrome Eklentisini Bağla ve Oyna
1. Chrome'da `chrome://extensions` aç → **Geliştirici Modu**'nu aç → **Paketlenmemiş öğe yükle** ile `extension/` klasörünü seç (zaten yüklüyse yenile `🔄`).
2. `https://www.tiktok.com` aç → sağdaki **Gacı Avı** panelinin üstündeki **⚙️** simgesine (veya eklenti ikonuna) tıkla, Vercel adresini (`https://....vercel.app`) yapıştır ve **`☁️ Bağlan`** de!
3. Arkadaşların ister 4G'de ister başka şehirde olsun, QR kodu okutup veya **📋 Linki Kopyala** ile attığın linke tıklayıp saniyeler içinde oyuna girer!

---

## Yerelde Test Etmek İçin
```bash
npm install
npm start
```
Yerelde `http://localhost:3456` adresinde çalışır (`.env.local` dosyasını otomatik okur).

---

## Oyun Kuralları
- **Başlangıç:** Varsayılan **20₺** bütçe ve **5 slot** (lobide değiştirilebilir).
- **Sıra Döngüsü:** Her tur ihaleyi başlatan kişi sırayla akar (`A → B → C → A...`).
- **Kimse Girmezse 1₺ Kuralı:** Süre dolduğunda kimse teklif vermezse, video **1₺** karşılığında o turun sıra sahibine gider!
- **+5 sn Uzatma:** Her yeni teklif geldiğinde kalan süre **+5 saniye** uzar (maksimum 20 sn).
- **Slot Rezervi:** Varsayılan olarak kalan her boş slot için 1₺ otomatik saklanır ki kimse parasını 1. videoda bitirip kilitlenmesin (lobiden kapatılabilir).
- **Kadroları Oylama & Podyum:** Tüm slotlar dolduğunda (veya istenen anda **Oylamaya Geç** ile) herkes telefonundan diğer oyuncuların 5'li kadrolarına **1–10 puan** verir ve kazanan podyumda açıklanır!
