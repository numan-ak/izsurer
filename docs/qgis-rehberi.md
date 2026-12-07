# QGIS rehberi

Bu rehber, İzsürer'in ürettiği katmanları QGIS'te açmayı, arama planını QGIS araçlarıyla adım adım yeniden üretmeyi
ve canlı arama verisini PostGIS üzerinden izlemeyi anlatır. QGIS 3.34 veya üstü önerilir.

**En kısa yol:** depodaki `qgis/izsurer.qgz` projesini açın. Katmanlar, semboloji ve dört baskı düzeni hazırdır;
iki örnek vakanın katmanları `qgis/ornek_vakalar.gpkg` içindedir. Aşağıdaki adımlar aynı sonuca QGIS araçlarıyla
sıfırdan nasıl ulaşılacağını gösterir.

Önce `start.bat` ile uygulamayı en az bir kez çalıştırın. Katmanlar şu klasöre yazılır:

```
data/areas/sakarya/
  qgis/yukselti_dem.tif      Copernicus DEM, 30 m, EPSG:32636
  qgis/egim_derece.tif       eğim
  qgis/arazi_ortusu.tif      ESA WorldCover (renk tablosu ve arazi_ortusu.qml stili)
  qgis/hiz_carpani.tif       arazi örtüsü ve yollara göre yürüme hızı çarpanı
  qgis/uzaklik_*.tif         yol, stabilize yol, patika ve dereye uzaklık (m)
  lines.geojson              OSM yol, patika ve dereler (kind alanı)
  water.geojson              su alanları
  places.geojson             yerleşimler ve zirveler
```

## 1. Proje ve katmanlar

1. Yeni proje açın, proje koordinat sistemini **EPSG:32636 (WGS 84 / UTM 36N)** yapın.
2. `qgis` klasöründeki GeoTIFF'leri ve üç GeoJSON dosyasını sürükleyip bırakın.
3. `arazi_ortusu.tif` katmanına sağ tıklayın, **Özellikler › Stil › Stil Yükle** ile `arazi_ortusu.qml` dosyasını seçin.
4. `lines.geojson` için **Kategorize** stil kullanın, `kind` alanına göre yol, stabilize yol, patika ve dereye ayrı
   renk verin.

## 2. Arazi analizi

| Adım | QGIS aracı | Girdi ve ayar |
| --- | --- | --- |
| Gölgelendirme | Raster › Analiz › Tepe gölgesi | `yukselti_dem.tif`, z faktörü 1.5 |
| Eğim | Raster › Analiz › Eğim | `yukselti_dem.tif`, derece; sonucu `egim_derece.tif` ile karşılaştırın |
| Eş yükselti | Raster › Çıkarım › Eş yükselti eğrisi | aralık 25 m |

## 3. Yürüme süresi (GRASS r.walk)

İzsürer yürüme süresini Tobler fonksiyonuyla hesaplar. QGIS'te aynı fikri GRASS `r.walk` aracıyla
uygulayabilirsiniz.

1. **Sürtünme yüzeyi.** Raster hesaplayıcıda (Raster › Raster Hesaplayıcı):

   ```
   if("hiz_carpani@1" > 0, 0.72 * (1 / "hiz_carpani@1" - 1), 1000)
   ```

   `r.walk`'ta sürtünme, 1 metreyi geçmek için eklenen saniyedir. 5 km/sa'te bir metre 0.72 saniye sürer; hız çarpanı
   0.5 olan ormanda süre iki katına çıkar, yani 0.72 saniye eklenir. Su hücreleri 1000 ile geçilmez kabul edilir.
   Çıktıyı `surtunme.tif` olarak kaydedin.
2. **Son görülme noktası.** Yeni bir nokta katmanı (EPSG:32636) oluşturup noktayı ekleyin veya
   uygulamadaki koordinatı kullanın.
3. İşlem Araç Kutusu › GRASS › Raster › **r.walk.points**: yükselti `yukselti_dem.tif`, sürtünme `surtunme.tif`,
   başlangıç noktaları katmanınız. Çıktı birikimli maliyet (saniye) rasteridir.
4. Raster hesaplayıcıda `"birikimli@1" / 3600` ile saate çevirin, **Tekli bant sözde renk** ile 1, 2, 4 ve 8 saat
   sınıflarını gösterin. Sonuç, uygulamadaki "Yürüme süresi çizgileri" katmanıyla karşılaştırılabilir.

## 4. Halka modeli

1. Son görülme noktasına **Vektör › Coğrafi İşleme › Tampon** aracını dört kez uygulayın. Mesafeler profile göre
   değişir; demans için 300, 800, 1900 ve 8300 m.
2. **Fark** aracıyla iç içe tamponlardan halkaları üretin.
3. Öznitelik tablosuna `kutle` alanı ekleyin: 0.25, 0.25, 0.25, 0.20.
4. Alan hesaplayıcıyla yoğunluk: `"kutle" / ($area / 1000000)` (olasılık / km²).
5. Halkaları yoğunluğa göre **Kademeli** stille gösterin. Bu, uygulamadaki olasılık yüzeyinin yalnızca kuş uçuşu
   bileşenidir; yürüme süresi ve çizgisel unsur çekimi eklendiğinde olasılığın vadiler ve yollar boyunca nasıl
   uzadığı görülür.

## 5. Uygulamanın olasılık yüzeyini analiz etme

1. Uygulamada bir arama açın ve sol paneldeki **GeoTIFF indir** düğmesiyle olasılık yüzeyini indirin
   (birim: olasılık / km²).
2. Raster › Raster Analizi › **Bölgesel istatistikler** aracını sektör katmanıyla çalıştırın (sonraki bölüm). Toplam
   değeri hücre alanıyla (km²) çarpınca sektör POA değerini elde edersiniz; uygulamadaki değerle eşleşmelidir.

## 6. Canlı PostGIS bağlantısı

1. Tarayıcı panelinde **PostgreSQL › Yeni Bağlantı**: sunucu `localhost`, port `5477`, veritabanı `izsurer`,
   kullanıcı ve parola `izsurer`.
2. `izsurer` şemasındaki görünümleri ekleyin:

   | Görünüm | İçerik |
   | --- | --- |
   | `v_segment_live` | Aktif aramaların sektörleri: POA, PDEN, öncelik, kümülatif POD, durum, ekip |
   | `v_track` | Ekiplerin GPS izleri |
   | `v_incident` | Olaylar ve son görülme noktaları |

3. `v_segment_live` için **Kademeli** stil, alan `pden`; etiket ifadesi `"sektor" || '\n%' || "poa_yuzde"`.
4. Katman özellikleri › Görüntüleme › **Katmanı belirli aralıklarla yenile**: 5 saniye. Web arayüzünde bir tarama
   işlendiğinde QGIS haritası da kendiliğinden güncellenir. Sunumda iki ekranı yan yana göstermek etkili olur.

## 7. Uydu görüntüsü ile ek analiz (isteğe bağlı)

Arazi örtüsü zaten Sentinel-1 ve Sentinel-2'den üretilmiş ESA WorldCover verisidir. Rapora doğrudan uydu
görüntüsü analizi eklemek için:

1. [Copernicus Browser](https://browser.dataspace.copernicus.eu) üzerinden çalışma alanı için bulutsuz bir
   Sentinel-2 L2A sahnesinin B04 (kırmızı) ve B08 (yakın kızılötesi) bantlarını indirin.
2. Raster hesaplayıcı ile NDVI: `("B08@1" - "B04@1") / ("B08@1" + "B04@1")`
3. Sektörler üzerinde NDVI ortalaması için Bölgesel istatistikler aracını çalıştırın. Yüksek NDVI sık bitki örtüsü
   demektir; bu sektörlerde tarama genişliği düşer ve aynı POD için daha fazla ekip saati gerekir.

## 8. Harita çıktısı

Proje › Yeni Baskı Düzeni: harita, gösterge, ölçek çubuğu, kuzey oku, başlık ve veri kaynakları metni ekleyin.
A3 yatay, 300 dpi PDF olarak dışa aktarın. Raporda kullanılacak önerilen paftalar:

1. Çalışma alanı: gölgelendirme, arazi örtüsü, yol ve dereler
2. Yürüme süresi yüzeyi ve son görülme noktası
3. Olasılık yüzeyi ve halkalar
4. Sektörler ve öncelik sırası (ilk 10 sektör etiketli)
5. İki tarama sonrası Bayes güncellemesi: aynı paftanın önce ve sonra hali
