# 12 — Kịch bản demo 10 phút

Chưa chia người nói vì chưa có số thành viên. Mỗi mục độc lập nên có thể chia tự do; ai nói mục nào thì phải tự giải thích được mục đó.

## Trước giờ (khoảng 10 phút)
```sh
docker compose up --build -d
curl http://127.0.0.1:3000/api/v1/health          # "status":"ok"
docker compose --profile lms stop lms; pnpm demo lms:remove --yes   # LMS chưa đăng ký
pnpm demo run mq 10 0 && pnpm demo run pubsub 10 0                  # chạy ấm
# chọn trước một sinh viên (sv0001–sv0010) chưa đăng ký đủ 24 tín chỉ
```
Keycloak cần khoảng 20 giây. Đăng nhập sẵn `quantri` vào phòng lab ở một cửa sổ riêng (phiên dùng chung theo trình duyệt, nên phần demo `sv0001`/`canbo` hãy dùng cửa sổ ẩn danh).

Mở sẵn: http://127.0.0.1:3000, RabbitMQ http://127.0.0.1:15672 (đã đăng nhập), terminal tại thư mục dự án. **Không build lại ngay trước giờ**: hãy build LMS sẵn bằng `docker compose --profile lms build lms`.

## Trình tự

| Phút | Làm | Nói |
|---|---|---|
| 0–1:30 | Mở cổng Sinh viên, đăng nhập `sv0001`, đăng ký một môn. Đăng xuất, đăng nhập `canbo` ở cổng Tài chính, bấm Chuyển cổng → Đào tạo: **không hỏi lại mật khẩu** | Một lần đăng ký, bốn hệ thống cập nhật. Academic chỉ phát sự kiện, không gọi từng nơi. Đây là ứng dụng; hai lab sau đây tách riêng từng mô hình |
| 1:30–2:15 | RabbitMQ → Exchanges → Bindings | direct: một queue. fanout: mỗi ứng dụng một queue. Đây là broker thật |
| 2:15–3:30 | MQ Lab: 100 sự kiện, 300 ms | Ready giảm dần, 3 unacked vì prefetch 1. 100 kết quả duy nhất. Chia gần đều là quan sát, không phải bảo đảm |
| 3:30–4:30 | Mô phỏng sự cố: tạm dừng 3 worker, chạy 10, tiếp tục | Queue giữ thông điệp; consumer ngừng không làm lượt chạy thất bại |
| 4:30–6 | Pub/Sub Lab: 100 sự kiện | 300 kết quả, cùng event ID ở ba ứng dụng |
| 6–7 | Chi tiết một sự kiện | confirm ≠ nhận ≠ commit ≠ ACK. Bản ghi lấy từ database của từng ứng dụng |
| 7–8 | `pnpm lms-proof 20` | 60 → 80 kết quả. Hash mã publisher, container và giờ khởi động không đổi. Lượt cũ không được phát lại |
| 8–9 | `docker compose stop rabbitmq`, đăng ký một môn ở cổng, `start` lại | Đăng ký không mất: "Chờ gửi", rồi tự gửi với cùng event ID. Đây là relay của Academic; không phải exactly-once |
| 9–10 | Trang So sánh | 31 s với 1 worker, 10,7 s với 3. Nêu giới hạn: 300 ms giả lập, một máy, một broker |

## Nếu hỏng
| Sự cố | Xử lý |
|---|---|
| Nút chạy bị khóa, banner đỏ | `docker compose start rabbitmq`, chờ khoảng 15 giây |
| Cổng báo "Chưa tải được dữ liệu từ X" | Dịch vụ X chưa chạy: `docker compose up -d X-campus`. Các phần khác vẫn đúng |
| "Đang có lượt chạy hoạt động" | Bấm Hủy, hoặc tiếp tục consumer đang tạm dừng |
| Số queue ở RabbitMQ lệch dashboard | Trang RabbitMQ trễ khoảng 5 giây; chờ rồi tải lại |
| Vừa `docker compose pause rabbitmq` | Docker báo `unhealthy` vài giây sau `unpause`, là bình thường |
| Không tới được trang đăng nhập | `docker compose up -d keycloak`, chờ 20 giây, bấm Thử lại. Vẫn hỏng: `docker compose -f compose.yaml -f compose.no-sso.yaml up -d demo-api` (chỉ mở phòng lab) |
| "Không có quyền truy cập" | Đang đăng nhập tài khoản khác; bấm Đăng xuất rồi dùng đúng tài khoản |
| Không chạy được gì | Trình bày `docs/evidence/` và nói rõ là kết quả đã ghi trước |

## Sau demo
`pnpm demo lms:remove --yes` sau khi `docker compose --profile lms stop lms`. Không chạy `down -v` nếu còn cần dữ liệu.
