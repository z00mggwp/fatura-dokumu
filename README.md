# Fatura Dökümü

Bir ayın e-fatura XML'lerini tek seferde bırakın: gelen ve giden faturaların **KDV dökümü**, firma özeti ve hepsinin Excel'i çıksın.
Kurulum yok, sunucu yok, üyelik yok. Dosyalar bilgisayarınızdan çıkmaz.

**[Tarayıcıda deneyin](https://z00mggwp.github.io/fatura-dokumu/)** ("Örnekle dene" düğmesi uydurma faturalar yükler)

![Ekran görüntüsü](docs/ekran.png)

## Ne yapar

- UBL-TR e-Fatura ve e-Arşiv XML'lerini okur. ZIP dosyalarını (iç içe olanlar dahil) açmadan bırakabilirsiniz.
- VKN/TCKN'nizi yazınca faturaları **Gelen / Giden** diye ayırır.
- KDV'yi yön, oran ve para birimine göre toplar. **İadeler** ayrı satırda durur, tevkifat ayrıca gösterilir.
- Aynı fatura iki kez yüklenirse (aynı ETTN) bir kez sayar.
- Kalem toplamı ya da KDV tutarı tutmayan faturayı işaretler.
- Döviz faturasında kur yazıyorsa matrah ve KDV'nin TL karşılığını gösterir.
- Tevkifatı ve KDV dışı vergileri (ÖİV, ÖTV gibi) ayrı tablolarda, istisna kodlarını KDV özetinde verir.
- Aya ya da tarih aralığına göre süzer.
- Excel dosyasında altı sayfa vardır: Faturalar, Kalemler, KDV Özeti, Tevkifat, Diğer Vergiler, Firma Özeti.
- Tek faturayı okunur halde gösterir ve yazdırır (PDF olarak da kaydedilir).

## Kullanım

Yukarıdaki bağlantıyı açın. İnternetsiz kullanmak için depoyu ZIP olarak indirip `index.html` dosyasına çift tıklayın.
Güncel bir Chrome, Edge, Firefox ya da Safari gerekir.

## Gizlilik

Sayfanın güvenlik politikası (CSP) dışarıya istek gönderilmesini engeller. Çerez ve izleme kodu yoktur.
Yalnızca yazdığınız VKN/TCKN, sonraki sefer hazır gelsin diye tarayıcınızda saklanır.

## Sınırlar

- Beyanname hazırlamaz, muhasebe programı yerine geçmez.
- İmzayı, şema uygunluğunu ve faturanın GİB kaydını **doğrulamaz**.
- Faturanın içindeki XSLT tasarımını kullanmaz, kendi sade görünümünü gösterir.
- e-İrsaliye, e-SMM ve e-Müstahsil makbuzu henüz okunmuyor.
- PDF'ten fatura okunmaz, XML gerekir.
- İptal ya da itiraz edilmiş faturalar XML'den anlaşılamaz; bunları yüklemeyin.
- TL karşılığı faturadaki kurla hesaplanır, kur ayrıca aranmaz.

## Geliştirme

```
npm test
```

Bağımlılık yoktur; Node 22 ya da üstü yeterlidir. Katkı için [CONTRIBUTING.md](CONTRIBUTING.md) dosyasına bakın.

## English

Drop Turkish e-invoice (UBL-TR) XML or ZIP files into a static web page to get a VAT breakdown of purchases and sales, a per-company summary and an Excel export. Nothing is uploaded. MIT licensed.

## Lisans

[MIT](LICENSE). İş yerinde ve müşteri faturalarında serbestçe kullanabilirsiniz.
