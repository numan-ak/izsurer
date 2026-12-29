<p align="center">
  <img src="web/public/favicon.svg" width="72" alt="" />
</p>

<h1 align="center">İzsürer</h1>

<p align="center">
  Ormanda kaybolan kişileri aramak için CBS tabanlı arama planlama sistemi.<br/>
  Son görülme noktası ve kişinin profiliyle, kişinin en olası nerede olduğunu hesaplar,<br/>
  alanı arama sektörlerine böler ve ekipler taradıkça önceliği Bayes kuralıyla günceller.
</p>

<p align="center">
  <a href="https://github.com/numan-ak/izsurer/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/numan-ak/izsurer/actions/workflows/ci.yml/badge.svg" /></a>
  <img alt="Python" src="https://img.shields.io/badge/Python-3.12-1B2730" />
  <img alt="PostGIS" src="https://img.shields.io/badge/PostGIS-3.4-1B2730" />
  <img alt="MapLibre" src="https://img.shields.io/badge/MapLibre_GL-4-1B2730" />
  <img alt="Lisans" src="https://img.shields.io/badge/lisans-MIT-E5336D" />
</p>

<p align="center">
  <a href="https://numanak.com/izsurer/"><b>Canlı demoyu aç</b></a>
  &nbsp;·&nbsp; <a href="docs/yontem.md">Yöntem</a>
  &nbsp;·&nbsp; <a href="docs/qgis-rehberi.md">QGIS rehberi</a>
  &nbsp;·&nbsp; <a href="docs/rapor/Izsurer_Rapor.pdf">Proje raporu</a>
  &nbsp;·&nbsp; <a href="docs/sunum/Izsurer_Sunum.pdf">Sunum</a>
</p>

![Koordinatör ekranı: eş olasılık eğrileri, sektörler ve öncelik sırası](docs/img/koordinator.png)

> **In English.** İzsürer is a search planning system for lost persons in forested terrain. Given the last known
> position and a lost person profile, it builds a probability surface from lost person behaviour statistics (ISRID ring
> model), anisotropic walking time (Tobler) and linear feature attraction, segments the search area along roads,
> trails and streams, ranks segments by probability density, and updates every segment with Bayes' rule as teams
> report their searches. Stack: Python (NumPy, SciPy, rasterio, Shapely), PostgreSQL + PostGIS, FastAPI, React +
> MapLibre GL, QGIS.

---

## Problem

Sakarya'nın ormanlık alanlarında her yıl kestane ve mantar toplayıcılar, yaşlılar ve doğa yürüyüşçüleri kayboluyor.
Mart 2026'da Geyve Dereköy'de kaybolan 75 yaşındaki bir vatandaş için 130 kişilik bir ekip kuruldu, alan 4 bölgeye
ayrıldı ve kişi 1 ve 2 numaralı bölgelerde bulundu. Ekim 2026'da Sapanca'da kestane toplamaya giden bir kişi aynı
ormanda hayatını kaybetmiş olarak bulundu.

Bu aramalarda en kritik soru şudur: **Ekipler önce nereye gitmeli?** Sahada bu karar çoğu zaman deneyim ve sezgiyle
verilir. Oysa arama ne kadar uzarsa kişiyi canlı bulma ihtimali o kadar düşer. İzsürer bu kararı arazi verisi, kayıp
kişi davranışı istatistikleri ve arama teorisiyle destekler.

## Nasıl çalışır

```mermaid
flowchart LR
  A[Son görülme noktası<br/>ve kişi profili] --> B[Yürüme süresi yüzeyi<br/>Tobler, 8 komşulu Dijkstra]
  A --> C[Halka modeli<br/>ISRID %25, %50, %75, %95]
  B --> D[Olasılık yüzeyi]
  C --> D
  E[Yol, patika, dere çekimi] --> D
  D --> F[Doğal sınırlı sektörler<br/>POA, PDEN, öncelik]
  F --> G[(PostGIS)]
  H[Ekip taraması<br/>POD veya GPS izi] --> G
  G -->|Bayes güncellemesi| F
  G --> I[QGIS]
  G --> J[Koordinatör ve saha ekranı]
```

1. **Yürüme süresi.** Copernicus DEM'den eğim, ESA WorldCover'dan arazi örtüsü alınır. Tobler yürüyüş fonksiyonu
   `v = 6·e^(−3.5·|s + 0.05|)` eğime göre hızı verir; orman, çalılık ve sulak alan hızı düşürür, yol ve patika artırır.
   Eğim yöne bağlı olduğundan ızgara yönlü bir graf olarak kurulur ve son görülme noktasından her hücreye en kısa
   yürüme süresi bulunur.
2. **Olasılık yüzeyi.** Kayıp kişilerin bulunduğu mesafelerin çeyrekleri (Koester, 2008) dört halka oluşturur ve her
   halka istatistiksel kütlesini alır. Aynı halkalar yürüme süresinden türetilen eşdeğer uzaklıkla da çizilir; dik
   yamacın arkası gerçekte olduğundan uzak sayılır. Halka içinde olasılık, profile özgü olarak yol, patika ve dere
   yakınına kaydırılır. Kaybolmadan bu yana geçen süre biliniyorsa yürüyerek ulaşılamayan yerler elenir.
3. **Sektörler.** Arama alanı, sahada kolayca izlenebilen yol, patika, dere ve göl kıyısıyla bölünür. Sektör boyutu
   son görülme noktasından uzaklaştıkça büyür: olasılığın yoğun olduğu merkezde küçük, dışta geniş sektörler oluşur.
   Her sektörün olasılığı (POA) ve yoğunluğu (PDEN) hesaplanır, öncelik yoğunluğa göre sıralanır.
4. **Eş olasılık eğrileri.** Olasılık yüzeyi, topoğrafik eş yükselti eğrileri gibi çizilir: her eğri, toplam
   olasılığın %25, %50, %75 veya %90'ını en küçük alanda toplayan bölgenin sınırıdır. Haritayı okuyan biri
   "kişi %50 ihtimalle bu çizginin içinde" bilgisini doğrudan görür.
5. **Bayes güncellemesi.** Bir ekip sektörü tarayıp kişiyi bulamadığında, taramanın tespit olasılığı (POD) ile
   o sektörün olasılığı düşer, diğer sektörlerin ve alan dışının olasılığı yükselir. POD elle seçilebilir ya da GPS
   izinden Koopman formülüyle `POD = 1 − e^(−W·L/A)` hesaplanır. Güncelleme PostGIS içinde, işlem güvenli bir
   PL/pgSQL fonksiyonuyla yapılır; bir tarama geri alındığında sonuç tutarlı kalır.

Ayrıntılı yöntem ve formüller: [docs/yontem.md](docs/yontem.md)

## Özellikler

* Dört kayıp kişi profili: demans, toplayıcı, yürüyüşçü, çocuk (kaynaklı mesafe dağılımlarıyla)
* Eş olasılık eğrileri ve bölgeleri, isteğe bağlı ısı yüzeyi, mesafe halkaları, yürüme süresi çizgileri
* Çalışma paftası: gerçek DEM'den üretilen kabartma ve eş yükselti eğrileri; yollar OSM sınıfına göre otoyol ve
  ana yol, köy yolu, stabilize yol ve patika olarak ayrı çizilir. Pafta dışında yerleşim, orman ve göl gösteren
  vektör bağlam altlığı
* Olasılık şeridi ve öncelik sırası: tarama işlendiğinde olasılığın sektörlerden alan dışına nasıl aktığı canlı görünür
* Dron tarama planı: seçilen sektör için uçuş yüksekliğine göre şerit aralığı, çim biçme rotası, süre, batarya
  sayısı ve arazi örtüsüne göre tahmini POD; rota KML (Google Earth, DJI) ve GPX olarak indirilir, uçuş tek tıkla
  tarama olarak işlenir
* Gün ışığı bilgisi: son görülme noktası için gün batımına veya gün doğumuna kalan süre
* Geri oynatma: aramanın her taramadan sonraki durumu adım adım izlenebilir
* Görev kartı: sahaya çıkan ekip için A4 yazdırılabilir kart (vektör sektör haritası, hat aralığı,
  hedef POD için gereken iz uzunluğu, profil davranışları, saha kayıt alanları)
* Ekip ataması, tarama kaydı, geri alma, ipucu ve bulunma noktası, olay günlüğü
* GPX yükleme veya telefondan GPS izi kaydıyla otomatik POD hesabı
* Saha ekranı: ekip kendi sektörlerini telefonda görür, taramayı bildirir
* Anlık senkronizasyon: koordinatör ve saha ekranları aynı anda güncellenir (Server Sent Events)
* QGIS ile canlı bağlantı: PostGIS görünümleri doğrudan QGIS katmanı olarak açılır
* GeoTIFF olasılık çıktısı, gündüz ve gece görünümü
* Sunucusuz GitHub Pages demosu: gerçek Sakarya verisiyle hazırlanmış iki vaka tarayıcıda çalışır

| Dron tarama planı | Gece görünümü ve geri oynatma |
| --- | --- |
| ![](docs/img/dron.png) | ![](docs/img/gece-ve-geri-oynatma.png) |

| Görev kartı | Saha ekranı |
| --- | --- |
| ![](docs/img/gorev-karti.png) | ![](docs/img/saha.png) |

Arayüzün tasarım dili: [docs/tasarim.md](docs/tasarim.md)

## Kurulum

Gereken tek şey [Docker Desktop](https://www.docker.com/products/docker-desktop/).

**Windows:** `start.bat` dosyasına çift tıklayın. İlk açılışta veritabanı kurulur, Sakarya çalışma alanının verisi
(Copernicus DEM, ESA WorldCover, OpenStreetMap) indirilip hazırlanır ve tarayıcı açılır. Bu adım bir kez yapılır.

**macOS ve Linux:** `./start.sh`

| Adres | İçerik |
| --- | --- |
| http://localhost:8077 | Koordinatör ekranı |
| http://localhost:8077/#/saha/&lt;olay&gt; | Saha ekranı |
| http://localhost:8077/docs | API belgeleri |
| localhost:5477 | PostGIS (veritabanı, kullanıcı ve parola: `izsurer`) |

API'de kimlik doğrulama yoktur. Bu yüzden iki port da yalnızca bu bilgisayardan açılır. Saha ekranını aynı ağdaki
telefonlardan açmak ya da veritabanı parolasını değiştirmek için `.env.example` dosyasını `.env` adıyla kopyalayıp
`IZSURER_HOST=0.0.0.0` ve `POSTGRES_PASSWORD` değerlerini yazın (parolayı veritabanı ilk kez kurulmadan önce).
Ağa açmayı yalnızca güvendiğiniz bir ağda yapın.

Durdurmak için `stop.bat`.

### Geliştirme

```bash
python -m venv .venv && .venv/Scripts/activate        # Linux: source .venv/bin/activate
pip install -r requirements-dev.txt
docker compose up -d db                                # yalnızca PostGIS
set IZSURER_DB=postgresql://izsurer:izsurer@localhost:5477/izsurer
python -m izsurer synthetic                            # internet gerektirmeyen test alanı
python -m izsurer prepare sakarya                      # gerçek veri
python -m izsurer serve --reload
cd web && npm install && npm run dev                   # http://localhost:5173
```

Komut satırından plan üretmek:

```bash
python -m izsurer plan sakarya --lon 30.27 --lat 40.68 --profile toplayici --elapsed 5
```

Testler: `pytest` (PostGIS testleri için `IZSURER_TEST_DB` ortam değişkenini tanımlayın).

## QGIS ile kullanım

**Hazır proje.** `qgis/izsurer.qgz` dosyasını QGIS 3.34 veya üstüyle açın. Proje göreli yollarla kaydedilmiştir:
altlık katmanlarını `data/areas/sakarya` klasöründen (veri bir kez hazırlandıktan sonra), iki örnek vakanın sektör,
eş olasılık ve son görülme katmanlarını `qgis/ornek_vakalar.gpkg` dosyasından okur. Projede dört baskı düzeni vardır:
çalışma alanı, yürüme süresi girdileri ve iki vakanın olasılık haritaları.

| Çalışma alanı | Eğim ve yürüme hızı çarpanı |
| --- | --- |
| ![](docs/img/qgis_01_calisma_alani.jpg) | ![](docs/img/qgis_02_egim_ve_hiz.jpg) |

| Sapanca vakası | Geyve vakası |
| --- | --- |
| ![](docs/img/qgis_03_olasilik_sapanca.jpg) | ![](docs/img/qgis_04_olasilik_geyve.jpg) |

QGIS'in Bölgesel istatistikler aracıyla sektörler üzerinde toplanan olasılık, uygulamanın POA değerlerinden en fazla
0,1 yüzde puan farklıdır (Sapanca 228, Geyve 177 sektör).

**Katmanlar.** Hazırlanan katmanlar `data/areas/sakarya/qgis` klasörüne yazılır: yükselti, eğim, arazi örtüsü (renk
tablosuyla), hız çarpanı ve çizgisel unsur uzaklıkları.

**Canlı arama.** QGIS'te PostGIS bağlantısı kurup `izsurer.v_segment_live`, `izsurer.v_track` ve `izsurer.v_incident`
görünümlerini açın; ekipler tarama işledikçe katmanı yenilemeniz yeterlidir. Analizin QGIS araçlarıyla adım adım
yeniden üretimi: [docs/qgis-rehberi.md](docs/qgis-rehberi.md)

## Proje yapısı

```
izsurer/
  engine/      yürüme süresi, olasılık modeli, sektörleme, arama teorisi
  data/        veri indirme ve hazırlama, sentetik test alanı
  db/          PostGIS şeması, Bayes fonksiyonu, QGIS görünümleri
  api/         FastAPI uç noktaları, canlı yayın
web/           React + MapLibre arayüzü (koordinatör, saha, demo)
docs/          yöntem, QGIS rehberi, rapor ve sunum
tests/         birim ve uçtan uca testler
```

## Veri kaynakları

| Veri | Kaynak | Lisans |
| --- | --- | --- |
| Sayısal yükselti modeli, 30 m | Copernicus DEM GLO-30, ESA | Copernicus DEM lisansı |
| Arazi örtüsü, 10 m | ESA WorldCover 2021 v200 (Sentinel-1 ve Sentinel-2) | CC BY 4.0 |
| Yol, patika, dere, yerleşim | OpenStreetMap katkıcıları | ODbL |
| Kayıp kişi davranışı | Koester (2008), ISRID; Twardy, Koester ve Gatt | Yayınlanmış özet istatistikler |

## Sınırlılıklar

* Mesafe dağılımları uluslararası verilerden (ISRID) gelir; Türkiye'ye özgü bir kayıp kişi veritabanı yoktur.
  Yerel vakalarla kalibrasyon gerekir.
* Toplayıcı profili için ISRID "Gatherer" çeyreklerine erişilemediği için yürüyüşçü dağılımı yerine geçen değer
  olarak kullanılır ve arayüzde bu belirtilir.
* Çizgisel unsur çekim katsayıları ve arazi sınıfı başına tarama genişlikleri uzman varsayımıdır; `profiles.json`
  dosyasından değiştirilebilir.
* Sistem bir karar destek aracıdır; saha koordinatörünün yargısının yerini almaz.

## Kaynakça

* Koester, R. J. (2008). *Lost Person Behavior: A Search and Rescue Guide on Where to Look for Land, Air and Water.* dbS Productions.
* Tobler, W. (1993). *Three Presentations on Geographical Analysis and Modeling.* NCGIA Technical Report 93-1.
* Koopman, B. O. (1946). *Search and Screening.* OEG Report No. 56.
* Stone, L. D. (1975). *Theory of Optimal Search.* Academic Press.
* Doherty, P. J., Guo, Q., Doke, J., Ferguson, D. (2014). An analysis of probability of area techniques for missing persons in Yosemite National Park. *Applied Geography*, 47, 99–110.
* Jacobs, M. (2016). *Terrain Based Probability Models for SAR.* Mountain Rescue Association.
* Twardy, C. R., Koester, R. J., Gatt, R. *Missing Person Behaviour: An Australian Study.* Australian National SAR Council raporu.

## Rapor ve sunum

Proje, Sakarya Üniversitesi Bilgisayar Mühendisliği Bölümü **Coğrafi Bilgi Sistemlerine Giriş** dersi
(Prof. Dr. Nejat YUMUŞAK) için dönem projesi olarak hazırlanmıştır.

* Rapor: [PDF](docs/rapor/Izsurer_Rapor.pdf), [Word](docs/rapor/Izsurer_Rapor.docx)
* Sunum: [PDF](docs/sunum/Izsurer_Sunum.pdf), [PowerPoint](docs/sunum/Izsurer_Sunum.pptx)

## Yazar

**Numan AK** · [numanak.com](https://numanak.com) · [GitHub](https://github.com/numan-ak) · [LinkedIn](https://www.linkedin.com/in/numan-ak) · [hello@numanak.com](mailto:hello@numanak.com)

## Lisans

MIT. Ayrıntılar için [LICENSE](LICENSE).
