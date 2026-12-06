# Yöntem

Bu belge İzsürer'in arama planını nasıl ürettiğini, kullanılan formülleri ve varsayımları açıklar. Ders raporu ve
sunum için temel kaynak olarak hazırlanmıştır.

## 1. Çalışma alanı ve veri

| Katman | Kaynak | İşlem |
| --- | --- | --- |
| Yükselti | Copernicus DEM GLO-30 | Bulut uyumlu GeoTIFF'ten pencere okuma, UTM 36N dilimine (EPSG:32636) bilineer yeniden örnekleme, 30 m |
| Arazi örtüsü | ESA WorldCover 2021 v200, 10 m | 30 m ızgaraya çoğunluk (mode) yeniden örnekleme |
| Yol, patika, dere | OpenStreetMap, Overpass API | `highway` ve `waterway` etiketlerine göre sınıflandırma, pafta sınırında kırpma, rasterleştirme |
| Su alanları | WorldCover sınıf 80 ve OSM `natural=water` | Maske birleştirme, açma morfolojisi, vektörleştirme |

Tüm katmanlar aynı ızgaraya hizalanır. Her çizgisel unsur için Öklid uzaklık dönüşümüyle (`distance_transform_edt`)
"unsura uzaklık" yüzeyi üretilir. Bu yüzeyler arama motorunun girdisi olduğu gibi QGIS'e de GeoTIFF olarak aktarılır.

Çizgisel unsurlar ayrıca haritada çizim önceliği ve sektör sınırı olup olmayacakları için sınıflandırılır:

| Sınıf | OSM etiketi | Haritada | Sektör sınırı |
| --- | --- | --- | --- |
| Otoyol ve ana yol | `motorway`, `trunk`, `primary`, `secondary` | Kalın, kenar çizgili | Evet |
| Köy yolu | `tertiary`, `unclassified` | Orta kalınlık | Evet |
| Stabilize yol | `track` | Kesikli | Evet |
| Patika | `path`, `bridleway` | İnce noktalı | Evet |
| Yerleşim içi yol | `residential`, `service` ve benzerleri | Yakın ölçekte, ince | Hayır |
| Yaya yolu | `footway`, `steps` ve benzerleri | Yakın ölçekte, ince | Hayır |
| Nehir ve dere | `river`, `canal`, `stream` | Mavi | Evet |
| Arık ve kanal | `ditch`, `drain` | Yalnızca yakın ölçekte | Hayır |

Yerleşim içi sokaklar ve arıklar sınır olarak kullanılsaydı köy içinde onlarca anlamsız küçük parça oluşurdu;
sahada ekip bunları ayrı sektör olarak takip edemez. Bu ayrım hesaplama süresini de yaklaşık üçte birine indirir.

## 2. Yürüme süresi yüzeyi

Yürüme hızı Tobler (1993) yürüyüş fonksiyonuyla eğime bağlı hesaplanır:

```
v(s) = 6 · exp(−3.5 · |s + 0.05|)   km/sa,     s = Δh / Δx
```

En yüksek hız (6 km/sa) hafif yokuş aşağıda (s = −0.05), düz zeminde yaklaşık 5.04 km/sa olur. Arazi örtüsü hızı bir
çarpanla düşürür:

| Sınıf | Hız çarpanı | Tarama genişliği (m) |
| --- | --- | --- |
| Ağaçlık | 0.50 | 15 |
| Çalılık | 0.55 | 20 |
| Çayır | 0.85 | 45 |
| Tarım alanı | 0.75 | 40 |
| Yapılaşmış alan | 0.90 | 30 |
| Sulak alan | 0.30 | 25 |
| Su | geçilemez | 0 |

Yol (1.0), stabilize yol (0.95) ve patika (0.85) üzerindeki hücrelerde çarpan bu değerlere yükseltilir. Profil hız
katsayısı (demans 0.55, çocuk 0.6, toplayıcı 0.8, yürüyüşçü 1.0) tüm hızları ölçekler.

Eğim yöne bağlı olduğu için ızgara 8 komşulu **yönlü** bir graf olarak kurulur. A hücresinden komşu B hücresine
geçiş süresi:

```
t(A→B) = d(A,B) / ( v(s_AB) · (m_A + m_B)/2 · k_profil )
```

`d` yatay mesafe (30 m veya 30·√2 m), `m` hız çarpanıdır. Tek kaynaklı Dijkstra algoritması (`scipy.sparse.csgraph`)
son görülme noktasından her hücreye en kısa yürüme süresini bulur. Kaybolmadan bu yana geçen süre `T` biliniyorsa
`t > T` olan hücreler kişinin ulaşamayacağı yerler olarak elenir.

## 3. Olasılık yüzeyi

### 3.1 Halka modeli

Koester'in (2008) Uluslararası Arama Kurtarma Olay Veritabanı (ISRID) özetleri, kayıp kişilerin son görülme
noktasından kuş uçuşu bulunma uzaklıklarının çeyreklerini verir:

| Profil | %25 | %50 | %75 | %95 | Kaynak |
| --- | --- | --- | --- | --- | --- |
| Demans | 0.3 km | 0.8 km | 1.9 km | 8.3 km | ISRID, ılıman dağlık |
| Yürüyüşçü | 1.1 km | 3.1 km | 5.8 km | 18.3 km | ISRID, n = 568 |
| Çocuk | 0.6 km | 1.1 km | 2.0 km | 5.0 km | Avustralya çalışması, n = 34 |
| Toplayıcı | 1.1 km | 3.1 km | 5.8 km | 18.3 km | Yürüyüşçü dağılımı yerine geçen değer |

Bu çeyrekler dört halka oluşturur ve halkalara 0.25, 0.25, 0.25 ve 0.20 olasılık kütlesi atanır. %95 halkasının
dışında kalan 0.05 "dünyanın geri kalanı" (ROW) olarak tutulur.

### 3.2 Yürüme süresi modeli

Aynı halkalar, kuş uçuşu yerine eşdeğer yürüme uzaklığıyla da çizilir:

```
d_eş = t · v_ref,      v_ref = 5.04 · k_profil · 0.8  km/sa
```

Böylece dik bir sırtın veya sık ormanın arkasındaki hücre, kuş uçuşu yakın olsa bile dış halkaya düşer. Bu yaklaşım
literatürdeki "yürüme süresi maliyeti" (walking time cost) modeline karşılık gelir.

### 3.3 Çizgisel unsur çekimi

Bulunma yerleri yol, patika ve derelerin yakınında yoğunlaşır (Jacobs, 2016). Toplayıcıların yarısı bir çizgisel
unsurun 15 m yakınında bulunur (Koester, 2023). Her hücreye bir çekim ağırlığı verilir:

```
w = max_f [ 1 + (a_f − 1) · exp(−d_f / λ) ],     λ = 25 m
```

`a_f` profile özgü çekim katsayısı, `d_f` unsura uzaklıktır. Önemli nokta: **halkanın toplam kütlesi korunur**,
ağırlık yalnızca halka içindeki dağılımı değiştirir. Böylece istatistiksel mesafe dağılımı bozulmaz.

### 3.4 Birleştirme

```
P = 0.5 · P_halka + 0.5 · P_yürüme
```

Halka sınırlarındaki basamaklar, son görülme noktasının konum belirsizliği (yaklaşık 60 m) kadar Gauss
yumuşatmasıyla giderilir; toplam kütle korunur. Çalışma alanının dışına taşan halka parçalarının kütlesi ROW'a
eklenir.

### 3.5 Eş olasılık eğrileri (en yüksek yoğunluk bölgeleri)

Olasılık yüzeyi görselleştirilirken hücreler yoğunluğa göre büyükten küçüğe sıralanır ve kümülatif toplam alınır.
Kümülatif toplamın p değerine ulaştığı hücrenin yoğunluğu `t_p` eşiğidir. `yoğunluk ≥ t_p` koşulunu sağlayan bölge,
toplam olasılığın p kadarını mümkün olan en küçük alanda toplar (highest density region). Bu bölgelerin sınırları
p = 0.25, 0.50, 0.75 ve 0.90 için çizilir. Yorumu basittir: kişi %50 olasılıkla %50 eğrisinin içindedir. Eğriler,
yol boyunca ince saçaklar oluşmaması için yaklaşık 120 m Gauss yumuşatmasından sonra marching squares
(`skimage.measure.find_contours`) ile çıkarılır.

## 4. Sektörleme

1. Arama alanı = %95 dairesi ∩ veri kapsamı − su alanları.
2. Yol, stabilize yol, patika ve dereler alan sınırıyla birlikte düğümlenir ve poligonlaştırılır (`shapely.polygonize`).
   Bu, sahada ekiplerin kolayca izleyebileceği doğal sınırlar üretir. Yerleşim içi yollar, yaya yolları ve arıklar
   sınır olarak kullanılmaz (bölüm 1).
3. Hedef sektör alanı uzaklıkla büyür:
   `A_hedef(d) = A0 · (1 + d / q50)^1.5`, `A0 = π·q50² / 20` (0.06 ile 1 km² arası), üst sınır 6 km².
   Hedefin 1.6 katından büyük sektörler dörtlü ağaç (quadtree) mantığıyla bölünür.
4. Hedefin %30'undan küçük parçalar en uzun ortak sınırı paylaştığı komşusuyla birleştirilir.
5. Her sektörün olasılığı (POA), sektör poligonunun rasterleştirilip hücre olasılıklarının toplanmasıyla bulunur.
   Yoğunluk `PDEN = POA / alan`. Kaynaklar kısıtlıyken önce en yüksek yoğunluklu sektör aranır.

## 5. Arama teorisi ve Bayes güncellemesi

**Tespit olasılığı.** Koopman'ın üstel tespit fonksiyonuna göre, etkin tarama genişliği `W` olan bir ekip `A` alanlı
bir sektörde `L` uzunluğunda iz bıraktığında:

```
C = W · L / A          (kapsama)
POD = 1 − exp(−C)
```

GPS izi yüklendiğinde izin her sektörle kesişen uzunluğu PostGIS'te `ST_Length(ST_Intersection(...)::geography)` ile
hesaplanır. İz yoksa koordinatör tarama yoğunluğundan POD seçer (hızlı %30, orta %50, sık hat %70, omuz omuza %85).

**Bulunamama sonrası güncelleme.** Sektör `s`, `POD_s` ile arandı ve kişi bulunamadıysa:

```
POA_s' = POA_s · (1 − POD_s) / (1 − Σ_j POA_j · POD_j)
POA_i' = POA_i              / (1 − Σ_j POA_j · POD_j)
```

Bağımsız aramalar sıradan bağımsız olduğu için sistem her seferinde başlangıç değerlerinden hesaplar:

```
kaçırma_i = Π_k (1 − POD_ik)
POA_i = POA0_i · kaçırma_i / (ROW0 + Σ_j POA0_j · kaçırma_j)
ROW   = ROW0 / (ROW0 + Σ_j POA0_j · kaçırma_j)
```

Bu hesap `izsurer.recompute()` PL/pgSQL fonksiyonunda, olay satırı kilitlenerek yapılır. Bir tarama kaydı
silindiğinde (geri al) olasılıklar tutarlı biçimde eski haline döner. Python ve SQL uygulamalarının aynı sonucu
verdiği testlerle doğrulanır (fark < 1e‑12).

**Kümülatif başarı.** Kişi arama alanındaysa şimdiye kadarki taramaların onu bulmuş olma olasılığı:

```
POS_kümülatif = 1 − ROW0 / ROW
```

ROW yükseldikçe arama alanının dışında olma ihtimali artar; bu, alanın genişletilmesi veya senaryonun gözden
geçirilmesi için bir uyarıdır.

## 6. Dron tarama planı

Seçilen sektör için termal veya görüntü kameralı bir dronun izleyeceği "çim biçme" (lawnmower) rotası üretilir.

```
Kamera izi genişliği     F = 2 · h · tan(HFOV / 2)            h: uçuş yüksekliği, HFOV = 70°
Hat aralığı              S = F · (1 − b)                      b = 0.20 bindirme
Etkin tespit genişliği   W = F · k_arazi
Tespit olasılığı         POD = 1 − e^(−W · L / A)             L: rota uzunluğu, A: sektör alanı
Süre                     t = L / v + n_dönüş · 8 sn          v = 8 m/sn
Batarya sayısı           ⌈ t / 22 dk ⌉
```

1. Sektörün en büyük parçasının köşeleri yerel düzlem koordinatlarına çevrilir ve temel bileşen analiziyle (PCA)
   ana ekseni bulunur. Hatlar bu eksene paralel çizilir; böylece uzun sektörlerde dönüş sayısı en aza iner.
2. Her hat, sektör poligonuyla kesiştirilir (tarama çizgisi ve kenar kesişimi). İçeride kalan parçalar sırayla
   bir ileri bir geri birleştirilerek tek bir rota elde edilir.
3. `k_arazi`, kişinin havadan görülebilme katsayısıdır: ağaçlık 0.30, çalılık 0.55, çayır 0.85, tarım alanı 0.80,
   yapılaşmış alan 0.50, çıplak alan 0.90. Ağaç örtüsü altında görsel kamera zayıf kaldığı için arayüz bu durumda
   termal kamera önerir.

Rota KML (Google Earth ve DJI uçuş planlayıcıları) ve GPX olarak indirilir. "Dron taramasını işle" düğmesi uçuşu,
hesaplanan POD ile normal bir tarama gibi Bayes güncellemesine sokar.

## 7. Doğrulama önerisi

Model, sonuçlanmış gerçek bir vakada şöyle sınanabilir:

1. Vakanın son görülme noktası ve profiliyle plan oluşturulur.
2. Kişinin bulunduğu nokta "Bulunma noktası" olarak işaretlenir.
3. Sistem, bulunma noktasının hangi sektörde olduğunu ve o sektörün başlangıçtaki öncelik sırasını olay günlüğüne yazar.

Birden fazla vaka için başlangıç sırasının dağılımı modelin isabetini ölçer. Sakarya'daki arama kurtarma
derneklerinden alınacak geçmiş vaka verisi bu kalibrasyon için en değerli girdidir.
