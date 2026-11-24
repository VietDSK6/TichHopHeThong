# Chỉ mục minh chứng

Ngày 2026-11-24. Máy: Apple M1 Pro, OrbStack (Docker 29.8.2), RabbitMQ 4.3.8, Node 24.22.2. Không con số nào dưới đây là dự kiến; tất cả lấy từ lần chạy thật.

| Nguồn | Commit | Cây làm việc |
|---|---|---|
| T08 (`results/T08-lms-proof.json`), T14 (`results/T14-*`), T15 | `e33ba28` | sạch |
| `results/integration.txt` (43 test) | `bdb5d8d` (mã giống `e33ba28`) | sạch |
| Ảnh `images/` | `e33ba28` | sạch |

## Theo yêu cầu đề bài

| Yêu cầu | Kiểm thử | Kết quả | Minh chứng |
|---|---|---|---|
| AS-01 Academic phát sự kiện | T01 | Đạt | `results/integration.txt`; `images/mq-event-inspector.png` |
| AS-02 Một queue, nhiều worker | T02, T03 | Đạt: 100 kết quả, 3 worker | `images/broker-mq-exchange.png`, `mq-running.png`, `mq-completed.png` |
| AS-03 Ba subscriber riêng | T06, T07 | Đạt: 3 queue, 300 kết quả | `images/broker-pubsub-exchange.png`, `pubsub-event-inspector.png` |
| AS-04 ID và nhật ký | T01, T07 | Đạt | `images/mq-event-inspector.png`; export JSON/CSV của từng lượt chạy |
| AS-05 Mỗi thông điệp một worker xử lý thành công | T02, T11, T12 | Đạt: 100 ID phân biệt, 1 lượt giao mỗi sự kiện khi bình thường | `results/integration.txt` |
| AS-06 Subscriber nhận theo đăng ký | T06, T07 | Đạt: cùng event ID ở 3 database | `images/pubsub-event-inspector.png` |
| AS-07 Thêm subscriber không sửa publisher | T08 | Đạt: 300 → 400; hash, container, mã nguồn publisher không đổi | `results/T08-lms-proof.json`; `images/broker-pubsub-exchange-with-lms.png`, `pubsub-with-lms.png` |
| AS-08 Tình huống lỗi | T04, T05, T09–T13, P04–P07, P09 | Đạt | `images/pubsub-outage-before.png`, `broker-outage-before.png`, `pubsub-outage-after.png`, `broker-outage-after.png`, `broker-down.png`, `portal-broker-down.png`, `portal-recovered.png` |
| AS-09 Chạy lại được | T15 | Clone mới, `--frozen-lockfile`, build `--no-cache` (97 s), làm theo README: hai lab, LMS và cổng đều chạy; 117 unit test đạt. Bộ test tích hợp đã chạy từ clone ở `aa194c5` (31/31), không lặp lại từ clone ở `e33ba28` |
| AS-10 Báo cáo và hiểu bài | – | **Nhóm tự thực hiện** | `docs/12-DEMO-SCRIPT.md`, `docs/13-CODE-WALKTHROUGH.md` |

## Theo kiểm thử

| Test | Kết quả đo |
|---|---|
| T01 | 1 sự kiện, 1 confirm, 1 học phí, ACK đã gửi |
| T02 | 100 confirm, 100 học phí phân biệt, mỗi sự kiện 1 lượt giao, 3 worker tham gia |
| T03 | Worker tạm dừng không commit thêm; các worker còn lại xong 30/30 |
| T04, T05 | Tồn đọng 10, 0 kết quả; sau khi tiếp tục đủ 10 |
| T06 | Cùng event ID ở 3 ứng dụng; 1 confirm, 3 ACK riêng |
| T07 | 100 mỗi ứng dụng, 300 tổng; học phí và thống kê khớp dữ liệu Academic |
| T08 | 400 kết quả; lượt cũ giữ 300; LMS không có sự kiện cũ |
| T09 | Tạm dừng và dừng container Notification: 20/30, tồn đọng 10, phục hồi đủ 30 |
| T10 | 5 loại thông điệp sai bị từ chối một lần, không lặp; Pub/Sub: mỗi ứng dụng từ chối bản của mình |
| T11 | Phát lại cùng ID: thêm lượt giao, không thêm kết quả |
| T12 | Kill worker sau commit, trước ACK: worker khác nhận lại, bỏ qua, 1 học phí |
| T13a–d | Broker dừng/đóng băng: `failed` hoặc `unknown`, không báo thành công giả; gửi lại cùng ID thì đủ. T13d: mọi `unknown` ghi nhận được đều đã đến nơi (số cụ thể trong `results/integration.txt`) |
| T14 | Trung vị 30,83 / 15,49 / 10,49 s với 1/2/3 worker; 9/9 lượt hợp lệ |
| T15 | Clone mới, `--frozen-lockfile`, build `--no-cache` (97 s), làm theo README: hai lab, LMS và cổng đều chạy; 117 unit test đạt. Bộ test tích hợp đã chạy từ clone ở `aa194c5` (31/31), không lặp lại từ clone ở `e33ba28` |
| Lô 1000 | 1000 học phí (MQ), 3000 kết quả (Pub/Sub); API trả lời dưới 2 s trong lúc chạy |
| T16 | Không thực hiện (tùy chọn) |

## Cổng nghiệp vụ (ADR 0005)

| Test | Kết quả đo | Ảnh |
|---|---|---|
| P01 | 1 đăng ký, 1 bản ghi ở mỗi trong 4 ứng dụng, cùng event ID | `portal-register.png`, `broker-campus-exchange.png`, `portal-topology.png` |
| P02, P03 | Trùng môn và quá 24 tín chỉ bị từ chối; bấm đúp chỉ một đăng ký | – |
| P04, P07 | Broker dừng, Academic bị kill: đăng ký còn, tự gửi sau, cùng event ID | `portal-broker-down.png`, `portal-recovered.png` |
| P05 | LMS dừng: ba ứng dụng kia xong, trang nói rõ, LMS tự bắt kịp | `portal-lms-paused.png` |
| P06 | 60 đăng ký đồng thời, 60 học phí duy nhất, 3 worker | `portal-finance.png` |
| P08 | Cổng và hai lab không có dữ liệu của nhau | – |
| P09 | Confirm bị mất: bản gửi lại bị cả 4 ứng dụng bỏ qua | – |

Kiểm tra bằng lỗi cố ý: tắt relay thì P04, P07, P09 hỏng; gửi lại với event ID mới thì P04, P07 hỏng. Mã đã khôi phục.

## Đọc kết quả cho đúng
- T14 bị chi phối bởi độ trễ giả lập 300 ms. Đó không phải năng lực hệ thống và không áp dụng cho máy khác.
- Không so tốc độ MQ với Pub/Sub: số kết quả trên mỗi sự kiện khác nhau.
- `ACK_SENT` là ứng dụng đã gọi ACK, không phải biên nhận của broker.
- Trang quản trị RabbitMQ trễ khoảng 5 giây; dashboard đọc số trực tiếp (ADR 0001).
- Dashboard chỉ thử trên Chrome.
