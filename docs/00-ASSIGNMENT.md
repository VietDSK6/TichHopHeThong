# 00 — Đề bài và tiêu chí nghiệm thu

Nguồn: tài liệu “Học phần: Nhập môn tích hợp hệ thống – Danh mục chủ đề bài tập lớn”, TS. Nguyễn Huy Trung, trang 1, 5 và 9, file `Chủ đề - sinh viên.docx` do người dùng cung cấp. Phần sau diễn giải yêu cầu gốc; mã yêu cầu là do nhóm đặt.

## Yêu cầu chính thức
- Kiến thức: Message Queue, Publish/Subscribe (Pub/Sub), Event-driven Integration, Producer, Consumer, Message Channel; phân phối thông điệp giữa nhiều worker và nhiều ứng dụng đăng ký nhận sự kiện.
- Academic phát `student.enrolled`.
- Hai kịch bản độc lập: (i) một queue được tiêu thụ bởi nhiều Finance Worker để phân chia tải; (ii) Pub/Sub phân phối bản sao sự kiện đến Finance, Notification, Analytics, mỗi ứng dụng có queue/subscription tương ứng.
- RabbitMQ hoặc tương đương; có ID sự kiện và nhật ký nhận tin.
- Chứng minh một thông điệp được một worker xử lý trong điều kiện xử lý thành công; các subscriber nhận sự kiện theo đăng ký; bổ sung subscriber không sửa mã publisher.
- Yêu cầu chung: demo trao đổi dữ liệu thực giữa các thành phần, ít nhất một tình huống lỗi/ngoại lệ, dữ liệu giả lập, mọi thành viên hiểu kiến trúc và luồng tích hợp; AI được phép hỗ trợ nhưng nhóm tự kiểm tra và giải thích được.
- Nộp báo cáo, mã nguồn/cấu hình/dữ liệu giả lập, hướng dẫn chạy lại, minh chứng kiểm thử và nhận xét.

## Rubric
| Tiêu chí | Trọng số |
|---|---:|
| Kiến thức lý thuyết, hiểu nguyên lý và so sánh giải pháp | 20% |
| Phân tích bài toán, thiết kế kiến trúc và luồng dữ liệu | 15% |
| Demo hoạt động và thể hiện đúng cơ chế tích hợp | 35% |
| Kiểm thử, minh chứng và khả năng chạy lại | 15% |
| Thuyết trình, vấn đáp và mức độ hiểu của từng thành viên | 15% |

## Traceability matrix
| ID | Yêu cầu gốc | Hiện thực | Test | Minh chứng |
|---|---|---|---|---|
| AS-01 | Academic phát sự kiện | AC-01..04 | T01 | Event JSON, log confirm |
| AS-02 | Một queue nhiều worker | MQ-01..03 | T02,T03 | Queue topology, log worker |
| AS-03 | Ba subscriber riêng | PS-01..03 | T06,T07 | Bindings, log 3 queue |
| AS-04 | ID và nhật ký | OBS-01..03 | T01,T07 | Event explorer, log export |
| AS-05 | Một worker thành công/message | MQ-03 | T02 | Unique event count, DB output |
| AS-06 | Subscriber nhận theo đăng ký | PS-02 | T06,T07 | Event ID giống nhau |
| AS-07 | Thêm subscriber không sửa publisher | PS-04 | T08 | Git diff/hash, binding, log mới |
| AS-08 | Kiểm thử ngoại lệ | CTRL-01 | T04,T05,T09 | Backlog và phục hồi |
| AS-09 | Có thể chạy lại | NFR-01 | T15 | Fresh clone instructions |
| AS-10 | Deliverables + hiểu nguyên lý | docs/10 | review | Báo cáo, demo, vấn đáp |

Mọi mã FR, số lượng 10/100/1000 events, lựa chọn stack và chức năng nâng cao là đề xuất nội bộ, không phải quy định của giảng viên. Mục tiêu hướng tới 9.5+ nhưng không đảm bảo điểm số.
