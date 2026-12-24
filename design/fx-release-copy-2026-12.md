# 為替の自動取得・Pro+ を開ける時に直す文の案（13 言語・付録）

**案。辞書はまだ変えていない**（公開の文は Human の承認が先）。直す場所の一覧は `design/t05-release-switches-2026-12.md` の「文の行ごとの一覧」。ja 以外は AI の下訳（母語の確認は H-X08）。

## 文の土台にした事実（今の実装）

- 新しい旅行は、作る時は手入力（`src/app/trip-create.tsx` に自動取得の配線は無い）。同意の後、レート設定で自動に切り替える。手動へも戻せる（`src/app/rate-setup.tsx`）
- 自動取得は Pro 以上。起動時・復帰時の定期的な自動更新は Pro+（`fx.settings.periodicProPlusOnly`・`shouldFetch`）。Pro はレート設定で自分で取り直す（旅行の作成の契機を呼ぶ画面は無い）
- 取得できない時は保存してあるレートが残る。自動で取得したレートが古い時は確認が必要、古すぎると使えない（手入力のレートに期限は無い＝`trip-rate-core.ts` の R2。`FX_STALENESS`・`fx.settings.revokeBody`・`fx.staleNotice.*`）。手動で入力できる
- 送る要求にあなたを識別する値・撮影した画像・支出の内容は含まない。IP アドレスはサーバーに届く（`fx.consent.body`）。公開版の接続先は自社の中継（`FX_SOURCE`）
- Pro+ の説明は、AI を開ける前の範囲（買い物マップ・旅行の予定＝`proplusPlans.hero.bodyNoAi`）だけ

## 入れ方

| 印 | 入れ先 | 開ける設定 |
|---|---|---|
| `rate` | `help.faq.rate.a` を置き換え | `FX_RELAY_URL` |
| `net` | `help.faq.network.a` の「翻訳の言語データ」の行の次に 1 行足す | `FX_RELAY_URL` |
| `plansFx` | `help.faq.plans.a` の末尾に足す。`plansPlus` が先に入っている時は、その前に入れる | `FX_RELAY_URL` |
| `plansBoth` | さらに末尾に足す（既存の `fx.settings.periodicProPlusOnly` と同じ文） | `FX_RELAY_URL` と `SHOW_PRO_PLUS` の両方 |
| `plansPlusQ` | `help.faq.plans.q` を置き換え | `SHOW_PRO_PLUS` |
| `plansPlus` | `help.faq.plans.a` の末尾に足す | `SHOW_PRO_PLUS` |

- 順は `plansFx` → `plansPlus` → `plansBoth`。日本語・中国語（繁体・簡体）は前の文との間に空白を入れない。タイ語を含むほかの言語は空白 1 つ
- 購入画面・比較表の項目名は、新しい訳を作らず、既存の `fx.settings.title` を使う案
- `net` を足すと、`help.faq.network.a` は 8 行から 9 行になる。`gx07g-screens.test.mjs` の行数（8）と箇条の範囲（`slice(1, 7)`）も同じ commit で直す

## 文の案

### ja
- rate: 旅行ごとのレートで換算します。レートは手入力します。Pro以上では、「為替レートの自動取得」に同意して、「レート設定」で自動に切り替えることもでき、手動にも戻せます。Proでは、レートの取り直しは「レート設定」で自分で行います。取得できない時は保存してあるレートが残り、手動で入力することもできます。自動で取得したレートが古い時は、使う前に確認が必要で、古すぎる時は使えません。レートを変えても、保存済みの記録は保存時のレートを維持します。
- net: ・為替レートの自動取得：同意した場合に、レートを取得するため中継のサーバーへ接続します（Pro以上）。撮影した画像や支出の内容は送りませんが、IPアドレスはサーバーに届きます。
- plansFx: Proでは「為替レートの自動取得」も使えます。
- plansBoth: 定期的な自動更新は Pro+ で使えます。
- plansPlusQ: 無料版・Pro・Pro+の違いは？
- plansPlus: Pro+では、Proの機能はすべてそのままに、買い物マップ・旅行の予定が加わります。

### en
- rate: Amounts are converted using a rate set for each trip. You enter the rate by hand. With Pro or higher, you can also agree to “Automatic exchange rate fetching” and switch a trip to automatic under “Rate settings”, and you can switch back to manual. With Pro, you refresh the rate yourself under “Rate settings”. If a rate can’t be fetched, the saved rate stays, and you can also enter one by hand. If an automatically fetched rate is old, you need to confirm it before use; if it is too old, it can’t be used. Even if you change the rate, records you’ve already saved keep the rate from when they were saved.
- net: • Automatic exchange rate fetching: if you agree to it, the app connects to our relay server to fetch rates (Pro or higher). Photos you took and your spending details are not sent, but your IP address reaches the server.
- plansFx: Pro also includes “Automatic exchange rate fetching”.
- plansBoth: Regular automatic updates are available with Pro+.
- plansPlusQ: What’s the difference between Free, Pro, and Pro+?
- plansPlus: Pro+: Everything in Pro stays as it is, and the shopping map and trip schedule are added.

### ko
- rate: 여행마다 정한 환율로 환산합니다. 환율은 직접 입력합니다. Pro 이상에서는 ‘환율 자동 가져오기’에 동의하고 ‘환율 설정’에서 자동으로 전환할 수도 있으며, 수동으로 되돌릴 수 있습니다. Pro에서는 환율을 다시 가져오는 작업을 ‘환율 설정’에서 직접 합니다. 가져오지 못할 때는 저장되어 있는 환율이 그대로 남고, 직접 입력할 수도 있습니다. 자동으로 가져온 환율이 오래된 경우에는 사용하기 전에 확인이 필요하며, 너무 오래된 경우에는 사용할 수 없습니다. 환율을 바꿔도 이미 저장한 기록은 저장 당시의 환율을 유지합니다.
- net: • 환율 자동 가져오기: 동의한 경우 환율을 가져오기 위해 중계 서버에 접속합니다(Pro 이상). 촬영한 이미지와 지출 내용은 보내지 않지만, IP 주소는 서버에 전달됩니다.
- plansFx: Pro에서는 ‘환율 자동 가져오기’도 사용할 수 있습니다.
- plansBoth: 정기 자동 업데이트는 Pro+에서 사용할 수 있습니다.
- plansPlusQ: 무료 버전, Pro, Pro+의 차이는 무엇인가요?
- plansPlus: Pro+: Pro의 모든 기능은 그대로 두고, 쇼핑 지도·여행 일정이 더해집니다.

### zh-Hant
- rate: 依每趟旅行設定的匯率換算。匯率由您手動輸入。Pro 以上方案也可以在同意「自動取得匯率」後，於「匯率設定」切換為自動取得，並可切回手動。Pro 方案需由您在「匯率設定」中自行重新取得匯率。無法取得時，已儲存的匯率會保留，也可以手動輸入。自動取得的匯率較舊時，使用前需要確認；過舊時則無法使用。即使變更匯率，已儲存的記錄仍會維持儲存當時的匯率。
- net: • 自動取得匯率：在您同意的情況下，為取得匯率會連線到中繼伺服器（Pro 以上）。不會傳送您拍攝的影像與支出內容，但您的 IP 位址會到達伺服器。
- plansFx: Pro 也可使用「自動取得匯率」。
- plansBoth: 定期自動更新需要 Pro+。
- plansPlusQ: 免費版、Pro 與 Pro+ 有什麼不同？
- plansPlus: Pro+：保留 Pro 的所有功能，並新增購物地圖與旅行行程。

### zh-Hans
- rate: 按每个旅行设定的汇率进行换算。汇率由您手动输入。Pro 及以上方案也可以在同意“自动获取汇率”后，在“汇率设置”中切换为自动获取，并可切回手动。Pro 方案需由您在“汇率设置”中自行重新获取汇率。无法获取时，已保存的汇率会保留，也可以手动输入。自动获取的汇率较旧时，使用前需要确认；过旧时则无法使用。即使更改汇率，已保存的记录也会保留保存时的汇率。
- net: • 自动获取汇率：在您同意的情况下，为获取汇率会连接到中继服务器（Pro 及以上）。不会发送您拍摄的图片和支出内容，但您的 IP 地址会到达服务器。
- plansFx: Pro 还可以使用“自动获取汇率”。
- plansBoth: 定期自动更新需要 Pro+。
- plansPlusQ: 免费版、Pro 和 Pro+ 有什么区别？
- plansPlus: Pro+：Pro 的全部功能保持不变，并新增购物地图和旅行行程。

### th
- rate: แปลงค่าตามอัตราที่กำหนดไว้สำหรับแต่ละทริป โดยคุณป้อนอัตราเอง ตั้งแต่ Pro ขึ้นไปสามารถยินยอมใช้ “ดึงอัตราแลกเปลี่ยนอัตโนมัติ” แล้วเปลี่ยนเป็นอัตโนมัติได้ใน “ตั้งค่าอัตรา” และเปลี่ยนกลับเป็นป้อนเองได้ สำหรับ Pro คุณต้องดึงอัตราใหม่เองใน “ตั้งค่าอัตรา” หากดึงอัตราไม่ได้ อัตราที่บันทึกไว้จะยังอยู่ และป้อนเองได้ด้วย หากอัตราที่ดึงอัตโนมัติเก่าแล้ว ต้องยืนยันก่อนใช้ และหากเก่าเกินไปจะใช้ไม่ได้ แม้เปลี่ยนอัตรา รายการที่บันทึกไว้แล้วจะคงอัตราตอนที่บันทึก
- net: • ดึงอัตราแลกเปลี่ยนอัตโนมัติ: เมื่อคุณยินยอม แอปจะเชื่อมต่อกับเซิร์ฟเวอร์ตัวกลางเพื่อดึงอัตรา (ตั้งแต่ Pro ขึ้นไป) ไม่มีการส่งภาพที่ถ่ายหรือรายละเอียดค่าใช้จ่าย แต่ที่อยู่ IP ของคุณจะไปถึงเซิร์ฟเวอร์
- plansFx: Pro ยังใช้ “ดึงอัตราแลกเปลี่ยนอัตโนมัติ” ได้ด้วย
- plansBoth: การอัปเดตอัตโนมัติเป็นระยะใช้ได้กับ Pro+
- plansPlusQ: เวอร์ชันฟรี, Pro และ Pro+ ต่างกันอย่างไร?
- plansPlus: Pro+: ฟีเจอร์ของ Pro ยังอยู่ครบ และเพิ่มแผนที่ช้อปปิ้งและกำหนดการทริป

### es
- rate: Los importes se convierten con el tipo de cambio fijado para cada viaje. El tipo de cambio lo escribes a mano. Con Pro o superior, también puedes aceptar la «Obtención automática del tipo de cambio» y pasar un viaje a automático en «Tipo de cambio», y puedes volver a manual. Con Pro, eres tú quien actualiza el tipo de cambio en «Tipo de cambio». Si no se puede obtener, se conserva el tipo de cambio guardado y también puedes escribirlo a mano. Si un tipo de cambio obtenido automáticamente es antiguo, debes confirmarlo antes de usarlo; si es demasiado antiguo, no se puede usar. Aunque cambies el tipo de cambio, los registros ya guardados conservan el del momento en que se guardaron.
- net: • Obtención automática del tipo de cambio: si la aceptas, la app se conecta al servidor intermediario para obtener el tipo de cambio (Pro o superior). No se envían las imágenes que tomaste ni el detalle de tus gastos, pero tu dirección IP llega al servidor.
- plansFx: Pro incluye además la «Obtención automática del tipo de cambio».
- plansBoth: La actualización automática periódica está disponible con Pro+.
- plansPlusQ: ¿Qué diferencia hay entre el plan gratuito, Pro y Pro+?
- plansPlus: Pro+: Todo lo de Pro se mantiene tal cual, y se agregan el mapa de compras y la agenda del viaje.

### fr
- rate: Les montants sont convertis avec le taux défini pour chaque voyage. Vous saisissez le taux à la main. Avec Pro ou une offre supérieure, vous pouvez aussi accepter la « Récupération automatique du taux de change » et passer un voyage en automatique dans « Réglages du taux », puis revenir en manuel. Avec Pro, vous actualisez vous-même le taux dans « Réglages du taux ». Si le taux ne peut pas être récupéré, le taux enregistré est conservé et vous pouvez aussi le saisir à la main. Si un taux récupéré automatiquement est ancien, vous devez le confirmer avant de l’utiliser ; s’il est trop ancien, il ne peut pas être utilisé. Même si vous changez le taux, les enregistrements déjà effectués conservent le taux en vigueur au moment de leur enregistrement.
- net: • Récupération automatique du taux de change : si vous l’acceptez, l’app se connecte au serveur relais pour récupérer les taux (Pro ou supérieur). Les images que vous avez prises et le détail de vos dépenses ne sont pas envoyés, mais votre adresse IP parvient au serveur.
- plansFx: Pro comprend aussi la « Récupération automatique du taux de change ».
- plansBoth: La mise à jour automatique régulière est disponible avec Pro+.
- plansPlusQ: Quelle différence entre la version gratuite, Pro et Pro+ ?
- plansPlus: Pro+ : Tout ce que contient Pro reste inchangé, et s’y ajoutent la carte des achats et le programme du voyage.

### de
- rate: Beträge werden mit dem für jede Reise festgelegten Kurs umgerechnet. Den Kurs gibst du manuell ein. Ab Pro kannst du außerdem dem „Automatischen Wechselkurs-Abruf“ zustimmen, eine Reise unter „Kurseinstellungen“ auf automatisch umstellen und wieder auf manuell zurückwechseln. Mit Pro aktualisierst du den Kurs selbst unter „Kurseinstellungen“. Kann kein Kurs abgerufen werden, bleibt der gespeicherte Kurs erhalten, und du kannst ihn auch manuell eingeben. Ist ein automatisch abgerufener Kurs alt, musst du ihn vor der Verwendung bestätigen; ist er zu alt, kann er nicht verwendet werden. Auch wenn du den Kurs änderst, behalten bereits gespeicherte Einträge den Kurs vom Zeitpunkt des Speicherns.
- net: • Automatischer Wechselkurs-Abruf: Wenn du zustimmst, verbindet sich die App zum Abrufen der Kurse mit dem Relay-Server (ab Pro). Deine Aufnahmen und Ausgabendetails werden nicht gesendet, aber deine IP-Adresse gelangt zum Server.
- plansFx: Zu Pro gehört auch die Funktion „Automatischer Wechselkurs-Abruf“.
- plansBoth: Regelmäßige automatische Updates sind mit Pro+ verfügbar.
- plansPlusQ: Was ist der Unterschied zwischen Gratisversion, Pro und Pro+?
- plansPlus: Pro+: Alles aus Pro bleibt, und es kommen Einkaufskarte und Reiseplan dazu.

### pt
- rate: Os valores são convertidos com a taxa definida para cada viagem. Você digita a taxa manualmente. Com o Pro ou superior, você também pode concordar com a “Obtenção automática da taxa de câmbio” e mudar uma viagem para automática em “Ajustes de taxa”, podendo voltar para manual. No Pro, você mesmo atualiza a taxa em “Ajustes de taxa”. Se não for possível obter a taxa, a taxa salva é mantida, e você também pode digitá-la manualmente. Se uma taxa obtida automaticamente estiver antiga, você precisa confirmá-la antes de usar; se estiver antiga demais, não pode ser usada. Mesmo que você mude a taxa, os registros já salvos mantêm a taxa do momento em que foram salvos.
- net: • Obtenção automática da taxa de câmbio: se você concordar, o app se conecta ao servidor intermediário para obter as taxas (Pro ou superior). As imagens que você tirou e os detalhes dos seus gastos não são enviados, mas seu endereço IP chega ao servidor.
- plansFx: O Pro também inclui a “Obtenção automática da taxa de câmbio”.
- plansBoth: A atualização automática periódica está disponível no Pro+.
- plansPlusQ: Qual é a diferença entre o plano gratuito, o Pro e o Pro+?
- plansPlus: Pro+: Tudo o que há no Pro continua igual, e são acrescentados o mapa de compras e a agenda da viagem.

### id
- rate: Konversi memakai kurs yang ditetapkan untuk tiap perjalanan. Kurs dimasukkan manual. Mulai dari Pro, Anda juga dapat menyetujui “Pengambilan kurs otomatis” lalu mengalihkan perjalanan ke otomatis di “Pengaturan kurs”, dan dapat kembali ke manual. Dengan Pro, Anda memperbarui kurs sendiri di “Pengaturan kurs”. Jika kurs tidak dapat diambil, kurs yang tersimpan tetap ada, dan kurs juga dapat dimasukkan manual. Jika kurs yang diambil otomatis sudah lama, kurs perlu dikonfirmasi sebelum dipakai; jika terlalu lama, kurs tidak dapat dipakai. Meskipun kurs diubah, catatan yang sudah tersimpan tetap memakai kurs saat disimpan.
- net: • Pengambilan kurs otomatis: jika Anda menyetujuinya, aplikasi terhubung ke server perantara untuk mengambil kurs (mulai dari Pro). Gambar yang Anda ambil dan rincian pengeluaran tidak dikirim, tetapi alamat IP Anda sampai ke server.
- plansFx: Pro juga mencakup “Pengambilan kurs otomatis”.
- plansBoth: Pembaruan otomatis berkala tersedia di Pro+.
- plansPlusQ: Apa beda versi gratis, Pro, dan Pro+?
- plansPlus: Pro+: Semua fitur Pro tetap ada, dan ditambah peta belanja serta jadwal perjalanan.

### vi
- rate: Số tiền được quy đổi theo tỷ giá đặt cho từng chuyến đi. Bạn nhập tỷ giá thủ công. Từ Pro trở lên, bạn cũng có thể đồng ý dùng “Tự động lấy tỷ giá” rồi chuyển chuyến đi sang tự động trong “Cài đặt tỷ giá”, và có thể chuyển lại thủ công. Với Pro, bạn tự lấy lại tỷ giá trong “Cài đặt tỷ giá”. Khi không lấy được tỷ giá, tỷ giá đã lưu vẫn được giữ, và bạn cũng có thể nhập thủ công. Nếu tỷ giá được lấy tự động đã cũ, bạn cần xác nhận trước khi dùng; nếu quá cũ thì không dùng được. Dù bạn đổi tỷ giá, các bản ghi đã lưu vẫn giữ tỷ giá tại thời điểm lưu.
- net: • Tự động lấy tỷ giá: nếu bạn đồng ý, ứng dụng sẽ kết nối đến máy chủ trung chuyển để lấy tỷ giá (từ Pro trở lên). Ảnh bạn đã chụp và chi tiết chi tiêu không được gửi đi, nhưng địa chỉ IP của bạn sẽ đến máy chủ.
- plansFx: Pro còn có “Tự động lấy tỷ giá”.
- plansBoth: Tự động cập nhật định kỳ dùng được ở gói Pro+.
- plansPlusQ: Bản miễn phí, Pro và Pro+ khác nhau thế nào?
- plansPlus: Pro+: Giữ nguyên mọi tính năng của Pro, và bổ sung bản đồ mua sắm và lịch trình chuyến đi.

### it
- rate: Gli importi vengono convertiti con il tasso impostato per ogni viaggio. Il tasso lo inserisci a mano. Con Pro o superiore puoi anche accettare l’“Acquisizione automatica del tasso di cambio” e passare un viaggio in automatico in “Impostazioni tasso”, e puoi tornare in manuale. Con Pro aggiorni tu il tasso in “Impostazioni tasso”. Se il tasso non può essere acquisito, resta quello salvato e puoi anche inserirlo a mano. Se un tasso acquisito automaticamente è vecchio, devi confermarlo prima di usarlo; se è troppo vecchio, non può essere usato. Anche se cambi il tasso, le registrazioni già salvate mantengono il tasso del momento del salvataggio.
- net: • Acquisizione automatica del tasso di cambio: se acconsenti, l’app si collega al server intermedio per acquisire i tassi (Pro o superiore). Le immagini che hai scattato e i dettagli delle spese non vengono inviati, ma il tuo indirizzo IP arriva al server.
- plansFx: Pro include anche l’“Acquisizione automatica del tasso di cambio”.
- plansBoth: L’aggiornamento automatico periodico è disponibile con Pro+.
- plansPlusQ: Che differenza c’è tra la versione gratuita, Pro e Pro+?
- plansPlus: Pro+: Tutte le funzioni di Pro restano invariate e si aggiungono la mappa acquisti e il programma di viaggio.
