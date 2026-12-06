# Tasarım dili

İzsürer'in arayüzü, arama kurtarma ekiplerinin masada kullandığı **plastik kaplı topoğrafya paftasından** yola çıkar.
Amaç, yorgun ve stres altındaki bir koordinatörün tek bakışta "önce nereye gidelim" sorusunun cevabını görmesidir.

## İlkeler

* **Harita her şeyin merkezidir.** Paneller paftanın çerçevesi gibidir: haritaya bakan kenarlarında ızgara çentikleri
  vardır, kart gölgesi ve yüzen kutular yerine düz kenar boşlukları kullanılır.
* **Olasılık da bir eş yükselti eğrisidir.** Olasılık, araziyi boyayan bir ısı haritası yerine topoğrafik eğri gibi
  çizilir. Kahverengi eş yükselti eğrileriyle aynı görsel dili konuşur, araziyi kapatmaz.
* **Tek bir vurgu rengi.** Ormanda iz işaretlemede kullanılan flama pembesi yalnızca eylemler, seçili sektör ve son
  görülme noktası için kullanılır. Olasılık için ondan türeyen koyu bir şarap tonu seçilmiştir.
* **Taranan alan yağlı kalemle taranır.** Gerçek paftalarda koordinatör taranan sektörü kalemle çizgiler; arayüzde
  de taranan sektörler çapraz tarama deseniyle gösterilir.
* **Çalışma alanı bir paftadır.** Kabartma, eş yükselti eğrileri ve sınıflandırılmış yollar yalnızca verinin
  hazırlandığı alan içinde çizilir; bu alan haritada hafif gölgeli bir kâğıt sayfa gibi durur. Sayfanın dışında soluk
  bir vektör bağlam altlığı (yerleşim, orman, göl, ana yollar) konumu kaybettirmez ama dikkati paftadan almaz.
* **Yol hiyerarşisi okunur.** Ana yollar kenar çizgili ve kalın, köy yolları orta, stabilize yollar kesikli, patikalar
  noktalıdır. Yerleşim içi sokaklar ve arıklar yalnızca yakınlaştırınca görünür.
* **Hareket yalnızca bir şey değiştiğinde.** Plan hesaplanırken son görülme noktasından dalga halkaları yayılır ve hangi adımın çalıştığı yazılır; yeni plan
  açılırken olasılık bölgeleri içten dışa belirir; bir tarama
  işlendiğinde olasılık şeridi ve öncelik sırası yeniden dağılır. Bunun dışında süs hareketi yoktur ve
  "hareketi azalt" sistem tercihine uyulur.

## Renkler

| Ad | Gündüz | Gece | Kullanım |
| --- | --- | --- | --- |
| Pafta | `#E6EBE3` | `#121A18` | Harita zemini |
| Çerçeve | `#F1F3EE` | `#18211F` | Paneller |
| Mürekkep | `#1B2730` | `#E3E8E1` | Metin, sektör sınırları |
| Eş yükselti | `#A47A4E` | `#8C6B4B` | Eğriler, olay kodları |
| Flama | `#E5336D` | `#FF4F86` | Eylem, seçim, son görülme noktası |
| Olasılık | `#8E1F3F` | `#F07A98` | Eş olasılık eğrileri ve bölgeleri |
| Ekip | `#2F6FB0` | `#6FA8E0` | Atanan sektörler, GPS izleri |

## Yazı

* **Overpass:** Yol tabelalarının yazı karakterinden türetilmiş, sahada uzaktan okunabilen bir sans serif. Tüm arayüz
  ve harita etiketleri. Sayılar tablo hizalı (tabular) rakamlarla yazılır.
* **Source Serif 4 İtalik:** Haritacılık geleneğindeki eğik su ve zirve adları gibi; olasılık eğrisi etiketleri,
  zirveler, notlar ve kaynak satırları.

## Gece görünümü

Gece operasyonlarında ekran parlaklığı göz uyumunu bozar. Gece görünümü koyu orman yeşili bir zemin kullanır,
vurgu renkleri karanlıkta ayırt edilebilecek kadar açılır, uydu altlığının parlaklığı düşürülür.
