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

## Luồng 5: đăng ký ở cổng khi broker hỏng
| Bước | Nơi | Cần nói được |
|---|---|---|
| 1 | `services/academic/src/campus.ts` `enroll` | Đăng ký và ý định phát trong **một** transaction; chặn trùng và quá tín chỉ |
| 2 | `campus.ts` `CampusRelay.publish` | Gửi ngay; thất bại thì trạng thái không phải `confirmed` |
| 3 | `campus.ts` `takeDue`, `#sweep` | Gửi lại bản đến hạn, **sự kiện đã lưu** nên cùng ID; thuê 10 giây để không gửi song song |
| 4 | `processOnce` ở bốn ứng dụng | Nếu bản trước đã đến thì bỏ qua (test P09) |
| 5 | `services/portal-api/src/sources.ts` `part` | Nguồn không trả lời → `available: false`, không phải danh sách rỗng |

Khác lab: lab **không** tự gửi lại, vì ở đó `failed`/`unknown` là thứ cần quan sát.

## Luồng 4: vì sao tin được dashboard
| Con số | Nguồn |
|---|---|
| Đã xác nhận | Academic, qua `#pullPublications` |
| Kết quả nghiệp vụ | Database của từng consumer, qua `#pullOutcomes` |
| Lượt giao, trùng, ACK | Nhật ký, nên ghi là "theo nhật ký" |
| Ready/unacked | RabbitMQ, số trực tiếp (`TOTALS` trong `broker-monitor.ts`) |

Trạng thái lượt chạy: `services/demo-api/src/run-state.ts` `nextRunState`, hàm thuần, có unit test.

## Luồng 6: đăng nhập một lần
| Bước | Nơi | Cần nói được |
|---|---|---|
| 1 | `apps/dashboard/src/utils/auth.ts` `signIn` | Chuyển sang Keycloak với code + PKCE; mật khẩu không bao giờ đi qua ứng dụng của mình |
| 2 | Keycloak | Phiên SSO nằm ở cookie của Keycloak, nên cổng thứ hai nhận code ngay |
| 3 | `packages/web/src/auth.ts` `verify` | API kiểm chữ ký, issuer, audience, hạn; không hỏi Keycloak từng lần |
| 4 | `auth.ts` `checkAccess` | Phải đúng **cả** cổng (`azp`) **và** vai |
| 5 | `auth.ts` `requireOwnStudent` | `student_id` trong token phải khớp đường dẫn |

SSO lo **ai là ai**; RabbitMQ lo **hệ thống nào biết chuyện gì**. Hai phần độc lập: Keycloak dừng thì sự kiện vẫn chạy (S07).

## Câu hỏi dễ gặp
| Hỏi | Đáp ngắn |
|---|---|
| "Direct" trong slide có phải direct exchange? | Không. Slide (Tiết 5, tr. 20): gửi thẳng, không có nơi lưu. Direct exchange là cách định tuyến của RabbitMQ, vẫn qua queue |
| MQ Lab có phải Point-to-Point? | Không theo nghĩa của slide (kết nối trực tiếp giữa hai ứng dụng). Academic chỉ nối tới broker; nhiều worker chia nhau một queue (competing consumers) |
| Queue là FIFO, sao kết quả không theo thứ tự? | Giao theo thứ tự vào queue, nhưng ba worker xử lý song song và message có thể được giao lại, nên thứ tự **hoàn tất** không được bảo đảm |
| Slide vẽ Topic, sao dùng fanout? | Mọi subscriber đều cần cùng một loại sự kiện. Topic exchange chỉ cần khi phải lọc theo loại; đổi sang topic không đổi nguyên lý |
| Có phải fire-and-forget? | Không. Publisher chờ confirm của broker và consumer ACK tay. Academic không chờ kết quả nghiệp vụ |
| Ba worker chung một database, có phải Shared Database? | Đó là ba tiến trình của **cùng một ứng dụng** Finance. Giữa các ứng dụng thì mỗi bên một database |
| RabbitMQ chết thì sao? | Đó là điểm lỗi đơn. Lab báo `failed`/`unknown`; cổng giữ đăng ký và tự gửi lại. Thật thì cần cụm nhiều node |
| Sao không kiểm tra công nợ trước khi đăng ký? | Việc cần câu trả lời ngay thì hợp request/response. Ở đây chỉ lan truyền việc **đã xảy ra** |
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
| Cổng thuộc mô hình nào? | Cả hai: fanout tới bốn ứng dụng, và ba Finance worker chia nhau một queue |
| Sự kiện cổng không có lượt chạy, sao vẫn chống trùng được? | Đợt đăng ký (`CAMPUS_PERIOD_ID`) thay cho run |
| SSO có thuộc chủ đề 07 không? | Không. Nhóm thêm để giống hệ thống thật; phần chính vẫn là MQ và Pub/Sub |
| Giao diện đã chặn, sao API còn kiểm? | Ai cũng gọi được API trực tiếp. Giao diện chỉ để tiện |
| Sinh viên lấy token của cổng tài chính thì sao? | Lấy được, nhưng không có vai nên 403 (S02) |
| Vì sao token chỉ sống 2 phút? | Đăng xuất hay thu hồi quyền có tác dụng nhanh; gia hạn bằng refresh token dùng một lần |
| Vì sao cần PKCE? | Code bị lộ cũng vô dụng nếu không có verifier (S08) |
| Keycloak chết thì sao? | Người đang đăng nhập dùng tiếp tới khi token hết hạn; không có khóa thì API trả 503, không cho qua (S07) |
| Vì sao cổng gọi HTTP tới các dịch vụ? | Chỉ để **đọc** và hiển thị. Nghiệp vụ lan truyền bằng sự kiện qua RabbitMQ |
| Pub/Sub có giữ thứ tự? | Không có thứ tự toàn cục giữa các queue và worker |

## Cách kiểm tra rằng test thật sự bắt lỗi
Đổi thử `#handle` để ACK trước commit rồi chạy T12: phải hỏng. Khôi phục bằng `git checkout -- packages`. Kết quả lần thử trước: ADR 0002.
