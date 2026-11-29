# Chỉ mục minh chứng

Ngày 2026-11-24. Máy: Apple M1 Pro, OrbStack (Docker 29.8.2), RabbitMQ 4.3.8, Node 24.22.2. Không con số nào dưới đây là dự kiến; tất cả lấy từ lần chạy thật.

| Nguồn | Commit | Cây làm việc |
|---|---|---|
| T08 (`results/T08-lms-proof.json`), T14 (`results/T14-*`), `results/integration.txt` (51 test) | `521a36e` | sạch |
| T15 và ảnh `images/` | `c6e9c33` | sạch lúc bắt đầu |
| `results/integration-2026-11-29.txt` (51 test, chạy lại) | `918258c` | sạch |

Chạy lại ngày 29/11/2026 ở `918258c` (thêm tự khởi động lại cho RabbitMQ và Keycloak, lệnh `pnpm demo ready`): 51/51 đạt. Số đo trong từng test thay đổi theo lần chạy, ví dụ T13d lần này 37 confirmed và 3 unknown (cả 3 đã đến nơi); các bảng dưới đây là lần chạy ở `521a36e`.

Từ `c6e9c33` đến `521a36e`, mã chỉ đổi `apps/dashboard/src/utils/auth.ts` (tab nhân đôi); còn lại là một dòng ADR 0006 và ảnh. T15 và ảnh không lặp lại sau thay đổi đó. Sau `521a36e` chỉ bỏ vài dòng chữ trên giao diện; `sso-home.png`, `sso-login.png`, `portal-register.png` được chụp lại sau đó. `comparison.png` lấy từ lần benchmark ở `c6e9c33` (30,96 / 10,54 s), nên lệch nhẹ so với T14 dưới đây.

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
| AS-09 Chạy lại được | T15 | Clone mới, `--frozen-lockfile`, build `--no-cache` (84 s), đổi mọi cổng, mật khẩu demo và bí mật CLI: hai lab, LMS, SSO và cổng sinh viên đều chạy; 140 unit test đạt. Bộ test tích hợp đã chạy từ clone ở `aa194c5` (31/31), không lặp lại từ clone ở `c6e9c33` |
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
| T14 | Trung vị 31,45 / 15,75 / 10,72 s với 1/2/3 worker; 9/9 lượt hợp lệ. Lần trước ở `c6e9c33`: 30,96 / 15,54 / 10,53 s |
| T15 | Clone mới, `--frozen-lockfile`, build `--no-cache` (84 s), đổi mọi cổng, mật khẩu demo và bí mật CLI: hai lab, LMS, SSO và cổng sinh viên đều chạy; 140 unit test đạt. Bộ test tích hợp đã chạy từ clone ở `aa194c5` (31/31), không lặp lại từ clone ở `c6e9c33` |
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

## SSO (ADR 0006)

| Test | Kết quả | Ảnh |
|---|---|---|
| S01 | Không token: 401 ở mọi endpoint; `/health` mở | – |
| S02 | Sai vai hoặc token của cổng khác: 403 | `sso-denied.png` |
| S03 | Sinh viên đọc, đăng ký, đánh dấu đọc thay người khác: 403 | – |
| S04 | Token bị sửa, `alg:none`, sai issuer hoặc audience, hết hạn: 401 | – |
| S05 | Sinh viên tự đổi `student_id`: bị từ chối | – |
| S06 | Đăng xuất: phiên chung kết thúc; access token sống tối đa 2 phút | – |
| S07 | Keycloak dừng: người đang đăng nhập và sự kiện vẫn chạy; không có khóa thì 503 | – |
| S08 | Đăng nhập một lần, mọi cổng cấp code không hỏi lại; PKCE và redirect URI bị kiểm | `sso-home.png`, `sso-login.png`, `sso-switcher.png` |

Lỗi cố ý: bỏ kiểm `azp`, `student_id`, `aud`, cho qua khi thiếu khóa, cho sinh viên sửa `student_id` thì S02, S03, S04, S07, S05 lần lượt hỏng. Mã đã khôi phục.

Trên Chrome, không có trong bộ test tự động: 13 trang ở 1280 và 390 px có 0 lỗi axe và không tràn ngang; ba tab cùng tài khoản (một tab nhân đôi) trong 300 giây có 657 lần gọi API đều 200 và không tab nào tải lại. Phép đo nhân đôi tab ban đầu đã phát hiện lỗi, sửa ở `d1425ad`.

Academic, các consumer và `packages/{event-contracts,rabbitmq-client}` không đổi so với `main` `2138a52`.

## Đọc kết quả cho đúng
- T14 bị chi phối bởi độ trễ giả lập 300 ms. Đó không phải năng lực hệ thống và không áp dụng cho máy khác.
- Không so tốc độ MQ với Pub/Sub: số kết quả trên mỗi sự kiện khác nhau.
- `ACK_SENT` là ứng dụng đã gọi ACK, không phải biên nhận của broker.
- Trang quản trị RabbitMQ trễ khoảng 5 giây; dashboard đọc số trực tiếp (ADR 0001).
- Dashboard chỉ thử trên Chrome.
