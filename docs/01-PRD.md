# 01 — Product Requirements Document

## Product
CampusFlow — University Event-driven Integration Lab. Web playground phục vụ sinh viên và giảng viên quan sát hai mô hình messaging trong nghiệp vụ đăng ký học phần. Academic là hệ thống nguồn; Finance tạo nghĩa vụ học phí (không phải thanh toán), Notification lưu thông báo giả lập, Analytics thống kê, LMS là subscriber mở rộng.

## Pain point
Khi đăng ký học phần phát sinh, nhiều ứng dụng cần phản ứng độc lập. Hệ thống gọi trực tiếp từng ứng dụng dễ phụ thuộc vào địa chỉ, thời điểm hoạt động và thay đổi thành phần. Hai mô hình trong đề bài giải quyết hai nhu cầu khác nhau: chia tải cùng nghiệp vụ và phân phối sự kiện cho nhiều nghiệp vụ. Không xem chúng là hai công nghệ loại trừ nhau.

## Goals / success
- Một run MQ 100 events có 100 kết quả Finance duy nhất trong điều kiện thành công; ít nhất hai worker tham gia trong test cấu hình phù hợp.
- Một run Pub/Sub 100 events có 100 outcome tại mỗi ứng dụng (300 tổng); thêm LMS, phát batch mới có 400 outcome theo bốn subscription.
- Thấy backlog thật khi consumer offline và phục hồi; truy vết theo ID; tái lập từ clone sạch.
- Đầu ra nghiệp vụ thật trong local database, logs và broker metrics, không chỉ hiệu ứng UI.

## Functional requirements
P0 = core release; P1 = enhanced target; P2 = optional.

| ID | Requirement | Priority | Acceptance |
|---|---|---|---|
| AC-01 | Seed sinh viên/học phần giả lập | P0 | Có thể chọn từ fixture deterministic |
| AC-02 | Đăng ký học phần và tạo event | P0 | Validate, lưu enrollment, ID duy nhất |
| AC-03 | Chọn lab và phát event thật | P0 | Broker confirm, status rõ nếu lỗi |
| AC-04 | Batch generator | P0 | 1/10/100 events, không trùng enrollment |
| AC-05 | Batch 1000 | P1 | Giới hạn, progress, không treo UI |
| MQ-01 | Shared queue | P0 | 1 queue nghiệp vụ, nhiều worker cùng consume |
| MQ-02 | Finance Worker độc lập | P0 | 3 process/container mặc định |
| MQ-03 | Tạo học phí, ACK | P0 | Worker ID + outcome; ACK sau commit |
| PS-01 | Fanout exchange | P0 | Một publish, routing tới queue đã bind |
| PS-02 | Finance/Notification/Analytics | P0 | Mỗi app có queue riêng + output riêng |
| PS-03 | Độc lập với ứng dụng khác | P0 | Dừng Notification không chặn 2 app còn lại |
| PS-04 | LMS subscriber plug-in | P0 | Bind queue mới, không sửa publisher |
| OBS-01 | Structured event log | P0 | Theo run/event/service/worker |
| OBS-02 | Run summary | P0 | Unique outcomes, attempts, expected/actual |
| OBS-03 | Event explorer | P1 | Timeline, payload, business outcome |
| OBS-04 | Broker metrics + live UI | P1 | Ready/unacked/consumer count, stale marker |
| CTRL-01 | Stop/start consumer | P0 | CLI hướng dẫn, không xóa queue |
| CTRL-02 | Điều khiển consumer từ UI | P1 | Pause/resume qua command local có timeout |
| CTRL-03 | Delay injection | P1 | 0/100/300/1000ms trước commit |
| CMP-01 | So sánh 2 run | P1 | Số event, outcome, duration, throughput |
| CMP-02 | Export evidence JSON/CSV | P1 | Số liệu thực, metadata cấu hình |
| REL-01 | Idempotent consumer | P1 | Redelivery không tạo output trùng |
| REL-02 | Lỗi không hợp lệ | P0 | Reject no requeue, ghi reason |
| REL-03 | Retry giới hạn / DLQ | P2 | Không retry vô hạn |

## Nonfunctional requirements
- NFR-01: reproducible Docker Compose setup, seed/test instructions, versioned dependencies.
- NFR-02: independent process boundaries; no direct business DB reads across systems; shared contracts only.
- NFR-03: manual ACK, durable queue, persistent messages, confirms. Document limits, not exactly-once.
- NFR-04: run isolation, timestamp UTC, truthful statuses, evidence export.
- NFR-05: no real personal data or credentials; local-only service/control endpoints.
- NFR-06: bounded input/consumer delay and timeouts; dashboard handles disconnects.
- NFR-07: understandable architecture, simple implementation; no production-grade HA or compliance promises.

## Portal (ADR 0005)
Bổ sung sau bản Enhanced, không đổi FR nào ở trên. Sinh viên đăng ký môn một lần; học phí, thông báo, lớp LMS và thống kê xuất hiện ở bốn ứng dụng độc lập.

| ID | Requirement | Acceptance |
|---|---|---|
| PO-01 | Đăng ký môn, chặn trùng, tối đa 24 tín chỉ | P01–P03 |
| PO-02 | Broker hoặc Academic hỏng không làm mất đăng ký | P04, P07 |
| PO-03 | Một ứng dụng hỏng không chặn ứng dụng khác; trang nói rõ phần chưa tải được | P05 |
| PO-04 | Nhiều Finance worker, mỗi đăng ký một học phí | P06 |
| PO-05 | Cách ly với hai lab | P08 |

## SSO (ADR 0006)
Một tài khoản cho bốn cổng; mỗi API tự kiểm token, vai và cổng; sinh viên chỉ thấy dữ liệu của mình. Ngoài đề bài; S01–S08.

## Out of scope
Auth/RBAC, real tuition payment, real email/SMS, real PTIT APIs, grading, timetable, mobile application, cloud deployment, Kubernetes, distributed tracing platform, multi-tenant production, full outbox/HA. Add P2 only after P0/P1 verification.
