# ADR 0005 — Cổng nghiệp vụ (portal)

Date: 2026-11-24. Status: accepted (plan duyệt bởi nhóm).

## Bối cảnh
Nhóm muốn sản phẩm giống hệ thống thật hơn. `CLAUDE.md` và docs/01 không cho làm hệ thống quản lý sinh viên đầy đủ; đây là ngoại lệ có giới hạn. Hai lab vẫn là hai kịch bản độc lập mà đề bài yêu cầu và không đổi hành vi. Cổng là một **ứng dụng** của hai mô hình.

## Quyết định
1. **Vhost `/campus` riêng**, exchange `campus.events` (fanout), bốn queue. Finance có ba worker cạnh tranh trên queue của mình: fanout giữa các ứng dụng, chia việc trong một ứng dụng.
2. **Đợt đăng ký thay cho run.** Event bắt buộc có `runId`; cổng dùng hằng `CAMPUS_PERIOD_ID`. `processOnce` và các ràng buộc duy nhất theo run dùng lại nguyên vẹn. `labSchema` (lượt chạy) vẫn chỉ có `mq`, `pubsub`; `eventLabSchema` thêm `campus`.
3. **Bảng riêng** trong DB của Academic (`campus_enrollments`, `campus_publications`); container và DB riêng cho mọi consumer. Lab không thấy dữ liệu cổng và ngược lại (test P08).
4. **Relay tự gửi lại**, chỉ cho cổng. Đăng ký và ý định phát nằm trong một transaction; bản chưa confirmed được gửi lại với cùng event ID, giãn cách 2–30 giây. Khác docs/04, nơi outbox nằm ngoài phạm vi. Lab giữ gửi lại thủ công vì ở đó `failed`/`unknown` là thứ cần quan sát.
   - Mỗi lần gửi được "thuê" 10 giây, dài hơn thời gian chờ confirm (5 giây), nên không gửi song song cùng một bản.
   - Vẫn là giao **ít nhất một lần**. Bản đến hai lần bị consumer bỏ qua.
   - Không chạy khi mất kết nối, để số lần gửi phản ánh lần gửi thật.
5. **portal-api không có database.** Mỗi phần của trang lấy từ dịch vụ sở hữu nó. Nguồn không trả lời thì phần đó là `available: false`, không phải danh sách rỗng hay số 0. Lỗi nghiệp vụ (409) giữ nguyên ý nghĩa; lỗi nội bộ thành 503 không lộ chi tiết.
6. **Chọn vai không phải bảo mật.** Không mật khẩu, không phân quyền. API chỉ trả lời trên máy này; demo-api chuyển tiếp `/api/portal/` tới đúng một địa chỉ cố định và vẫn chặn Host/Origin lạ.
7. **Một web origin.** demo-api phục vụ giao diện nên khi nó dừng thì không mở được trang; sự kiện vẫn được xử lý.

## Giới hạn
Không hủy đăng ký, sĩ số, trùng lịch, thanh toán. Học phí, giới hạn 24 tín chỉ và mọi dữ liệu là giả lập. Một broker, một máy.
