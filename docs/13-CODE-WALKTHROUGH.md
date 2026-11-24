# 13 — Đọc code để vấn đáp

Mỗi thành viên nên tự đi hết một luồng và một kiểm thử, không nhìn tài liệu. Tìm theo **tên hàm** (số dòng thay đổi theo thời gian).

## Luồng 1: từ đăng ký đến học phí (MQ)
| Bước | Nơi | Cần nói được |
|---|---|---|
| 1 | `services/academic/src/store.ts` `createJob` | Đăng ký và sự kiện ghi trong **một** transaction |
| 2 | `store.ts` `takePending` | Đếm lần gửi **trước** khi gửi, để nếu sập còn dấu vết |
| 3 | `publishing.ts` `publishOne` | Publisher chỉ biết exchange và routing key (`LAB_EXCHANGES`), không biết queue nào |
| 4 | `packages/rabbitmq-client/src/publisher.ts` `publish` | Persistent, `mandatory`, và ba kết cục: confirmed / failed / unknown |
| 5 | `packages/rabbitmq-client/src/consumer.ts` `#handle` | RECEIVED → kiểm tra → trễ → **commit** → **ACK** |
| 6 | `packages/service-kit/src/idempotency.ts` `processOnce` | Kiểm tra, ghi học phí và ghi `processed_events` trong một transaction |
| 7 | `services/finance/src/domain.ts` `createFee` | Số nguyên VND, `UNPAID`, không phải thanh toán |

## Luồng 2: thêm LMS (Pub/Sub)
1. `services/lms/src/main.ts` gọi `assertPubsubSubscription`: LMS **tự** tạo queue và binding.
2. `infrastructure/rabbitmq/src/main.ts` không có LMS.
3. `services/demo-api/src/broker-monitor.ts` `fresh`: số đích kỳ vọng đọc từ binding thật.
4. `services/demo-api/src/registry.ts` có sẵn LMS ở dạng tùy chọn để **quan sát**. Nếu bị hỏi: đúng, nhưng đây là bên quan sát; publisher không có danh sách nào.

## Luồng 3: khi worker chết trước ACK
`tests/integration/reliability.test.ts` T12: worker commit rồi bị giữ trước ACK → bị kill → broker giao lại với `redelivered=true` → `processOnce` thấy đã xử lý → `DUPLICATE_SKIPPED` → ACK. Một học phí.

## Luồng 4: vì sao tin được dashboard
| Con số | Nguồn |
|---|---|
| Đã xác nhận | Academic, qua `#pullPublications` |
| Kết quả nghiệp vụ | Database của từng consumer, qua `#pullOutcomes` |
| Lượt giao, trùng, ACK | Nhật ký, nên ghi là "theo nhật ký" |
| Ready/unacked | RabbitMQ, số trực tiếp (`TOTALS` trong `broker-monitor.ts`) |

Trạng thái lượt chạy: `services/demo-api/src/run-state.ts` `nextRunState`, hàm thuần, có unit test.

## Câu hỏi dễ gặp
| Hỏi | Đáp ngắn |
|---|---|
| Vì sao ACK sau commit? | ACK trước mà worker chết thì mất việc. ACK sau thì nhiều nhất là giao lại, và idempotency xử lý |
| Có phải exactly-once? | Không. Giao ít nhất một lần khi broker và volume còn; kết quả không trùng nhờ idempotency |
| `unknown` khác `failed`? | `failed`: chắc chắn chưa được nhận. `unknown`: đã gửi nhưng không có câu trả lời. T13d cho thấy thông điệp vẫn có thể đến |
| Vì sao gửi lại phải cùng ID? | Nếu bản trước đã đến, ID mới sẽ tạo học phí thứ hai |
| Vì sao không quorum queue? | Một node; classic durable dễ giải thích (ADR 0001) |
| `BEGIN IMMEDIATE` để làm gì? | Lấy khóa ghi ngay. Transaction đọc rồi mới ghi có thể gặp `SQLITE_BUSY` tức thì |
| Ba worker chung một SQLite có an toàn? | Cùng một máy, named volume, WAL. Test WAL cho 3 container cùng ghi: 200 kết quả, 400 trùng bị bỏ qua |
| Nếu demo-api chết? | Worker vẫn chạy; mở lại thì đối soát từ các dịch vụ (có test) |
| Academic chết giữa lúc gửi? | Khi khởi động lại: chưa gửi → `failed`, đã gửi chưa rõ → `unknown`. Không có outbox, đây là giới hạn |
| Vì sao không xử lý lại vô hạn? | Sai định dạng: từ chối không requeue. Lỗi tạm: thử tối đa 3 lần nữa rồi consumer tự dừng |
| Prefetch 1 có nghĩa gì? | Mỗi consumer giữ tối đa một thông điệp chưa ACK, nên việc chuyển cho worker rảnh. Không bảo đảm chia đều |
| Fanout có dùng routing key? | Không. Key chỉ để dễ đọc |
| Pub/Sub có giữ thứ tự? | Không có thứ tự toàn cục giữa các queue và worker |

## Cách kiểm tra rằng test thật sự bắt lỗi
Đổi thử `#handle` để ACK trước commit rồi chạy T12: phải hỏng. Khôi phục bằng `git checkout -- packages`. Kết quả lần thử trước: ADR 0002.
