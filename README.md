# CampusFlow — University Event-driven Integration Lab

Bài tập lớn môn Nhập môn Tích hợp hệ thống, PTIT — Chủ đề 07: Tích hợp theo mô hình Message Queue và Publish/Subscribe.

## Mục tiêu
Xây dựng một web playground sử dụng RabbitMQ thật để minh họa hai kịch bản độc lập: nhiều Finance Worker cạnh tranh trên một queue, và nhiều ứng dụng nhận bản sao sự kiện `student.enrolled` qua Pub/Sub. Dashboard quan sát dữ liệu thực, không giả lập kết quả tích hợp bằng frontend.

## Tài liệu
| File | Nội dung |
|---|---|
| `docs/00-ASSIGNMENT.md` | Đề bài, rubric, ma trận truy vết |
| `docs/01-PRD.md` | Sản phẩm và functional requirements |
| `docs/02-SCOPE-AND-ROADMAP.md` | MVP, enhanced, milestone, phân công |
| `docs/03-USER-FLOWS.md` | Luồng sử dụng và trạng thái |
| `docs/04-BUSINESS-RULES.md` | Quy tắc nghiệp vụ, messaging semantics |
| `docs/05-DATA-AND-EVENT-CONTRACT.md` | Schema, dữ liệu, event, log |
| `docs/06-TECH-ARCHITECTURE.md` | Kiến trúc, RabbitMQ, reliability, deployment |
| `docs/07-API-AND-OBSERVABILITY.md` | API, metrics, event stream |
| `docs/08-UI-UX.md` | Giao diện và design system |
| `docs/09-TEST-PLAN.md` | Kiểm thử, acceptance, benchmark |
| `docs/10-DEMO-AND-REPORT.md` | Kịch bản bảo vệ và sản phẩm nộp |
| `docs/11-ENGINEERING-WORKFLOW.md` | Quy trình code, quality gates, DoD |
| `docs/12-DEMO-SCRIPT.md` | Kịch bản demo 10 phút và xử lý sự cố |
| `docs/13-CODE-WALKTHROUGH.md` | Đọc code để vấn đáp |
| `docs/evidence/README.md` | Chỉ mục minh chứng theo AS và test |
| `docs/decisions/` | Các quyết định thiết kế (ADR) |

## Quyết định kỹ thuật
TypeScript monorepo, React (UmiJS Max + Ant Design 5), Express, RabbitMQ/amqplib, SQLite, Docker Compose, SSE, Zod, Vitest. Tất cả dữ liệu sinh viên là giả lập. Không cần cloud hay tài khoản bên ngoài. Không tích hợp LMS thật.

Các yêu cầu chính thức nằm trong 00-ASSIGNMENT; mọi số lượng test, UI, công nghệ cụ thể và kế hoạch khác là đề xuất thiết kế của nhóm, không phải yêu cầu bổ sung của giảng viên.

## Trạng thái hiện thực
Đã có: nền tảng (Phase 1), MQ Lab (Phase 2, T01–T05), Pub/Sub Lab và LMS (Phase 3, T06–T09), kiểm thử độ tin cậy T10–T13, SSE, export, dashboard, trang so sánh và benchmark T14 (Phase 5). Phase 6: đã thử clone sạch trên một máy; cổng nghiệp vụ (ADR 0005, P01–P09), SSO cho mọi cổng (ADR 0006, S01–S08); minh chứng ở `docs/evidence/README.md`, kịch bản ở `docs/12-DEMO-SCRIPT.md`, đọc code ở `docs/13-CODE-WALKTHROUGH.md`. Đã chạy thử trên máy thứ hai (nhóm xác nhận). Các quyết định thiết kế: `docs/decisions/`.

## Cài đặt và chạy
Yêu cầu: Docker (OrbStack hoặc Docker Desktop), Node 24.15+ (< 25), pnpm 10.28.2. Dùng nvm hoặc fnm thì chạy `nvm use` / `fnm use` trong thư mục dự án để lấy đúng bản ghi trong `.nvmrc`.

```sh
cp .env.example .env            # đổi mật khẩu; .env không được commit
pnpm install --frozen-lockfile
COMMIT_SHA=$(git rev-parse HEAD) docker compose up --build -d   # toàn bộ stack, trừ LMS của Pub/Sub Lab
curl http://127.0.0.1:3000/api/v1/health
pnpm demo ready                 # chờ mọi dịch vụ nối xong RabbitMQ (vài giây sau khi "healthy")
```
Trên Windows (CMD): thay `cp` bằng `copy` và bỏ phần `COMMIT_SHA=...`; nó chỉ để ghi mã commit vào file xuất.

Mở **http://127.0.0.1:3000** để chọn cổng. Một tài khoản dùng cho mọi cổng (SSO, ADR 0006); mật khẩu là `SSO_DEMO_PASSWORD` trong `.env`.

| Cổng | Địa chỉ | Tài khoản demo |
|---|---|---|
| Sinh viên | http://127.0.0.1:3001 | `sv0001` đến `sv0010` |
| Tài chính | http://127.0.0.1:3002 | `taichinh`, `canbo` |
| Đào tạo | http://127.0.0.1:3003 | `daotao`, `canbo` |
| Phòng thí nghiệm | http://127.0.0.1:3000/dashboard | `quantri` |
| Keycloak | http://127.0.0.1:8088 | `admin` / `SSO_ADMIN_PASSWORD` |

Nâng cấp từ bản trước: chép các biến từ dòng "One SSO" trong `.env.example` vào `.env`. Sửa `infrastructure/keycloak/realm.json` xong thì tạo lại Keycloak: `docker compose up -d --force-recreate --no-deps keycloak`. Giao diện tiếng Việt/English. Phát triển giao diện phòng lab: `docker compose -f compose.yaml -f compose.no-sso.yaml up -d demo-api` rồi `pnpm dev:dashboard`; xong thì `docker compose up -d demo-api`.

Khẩn cấp khi Keycloak không chạy được: cùng lệnh `compose.no-sso.yaml` ở trên mở **riêng phòng lab** không cần đăng nhập.

`compose.yaml` đặt sẵn tên project `campusflow`. Nếu máy đã chạy một bản khác, đổi cả bảy cổng (`*_PORT`) trong `.env` và đặt `export COMPOSE_PROJECT_NAME=campusflow-2` trước mọi lệnh, nếu không hai bản sẽ dùng chung container và dữ liệu.

Dữ liệu sinh viên/học phần giả lập (250 sinh viên, 12 học phần) được Academic tự seed khi khởi động, không cần lệnh riêng. RabbitMQ Management: http://127.0.0.1:15672 (tài khoản trong `.env`).

```sh
pnpm smoke                                # kiểm tra broker thật trong vhost /smoke riêng
pnpm demo run mq 100 300                  # 100 sự kiện, delay 300 ms
pnpm demo status mq
pnpm demo pause mq finance-worker-2       # dừng nhận, giữ nguyên queue và binding
pnpm demo resume mq finance-worker-2
docker compose stop finance-worker-1      # tình huống lỗi qua CLI; start lại để phục hồi
docker compose logs finance-worker-1
```

Cổng nghiệp vụ (ADR 0005): thử tạm dừng `lms-campus` ở trang Mô phỏng sự cố, đăng ký một môn, rồi tiếp tục; hoặc dừng broker khi đăng ký:
```sh
docker compose stop rabbitmq      # đăng ký vẫn được lưu, trạng thái "Chờ gửi"
docker compose start rabbitmq     # tự gửi, cùng event ID, không cần thao tác
```

Pub/Sub Lab:
```sh
pnpm demo run pubsub 100 0
pnpm demo pause pubsub notification       # Finance/Analytics vẫn xong, notification.events tồn đọng
pnpm demo resume pubsub notification
```

Thêm LMS mà không sửa publisher (AS-07):
```sh
pnpm lms-proof 100                        # tự động: đo publisher, chạy 3 đích, thêm LMS, chạy 4 đích, so sánh
# hoặc từng bước:
docker compose --profile lms up -d --build --no-deps lms
pnpm demo run pubsub 100 0                # run MỚI có 400 outcome; run cũ giữ 300, không replay
```
Dừng LMS không xóa `lms.events`: run sau vẫn chờ đủ 4 đích. Để tập lại từ đầu:
```sh
docker compose --profile lms stop lms && pnpm demo lms:remove --yes
```

Benchmark T14 (khoảng 3,5 phút; tự tạm dừng/khôi phục worker giữa các lượt, không chạy khi đang demo):
```sh
pnpm benchmark                # 3 lần lặp × 1/2/3 worker, 100 sự kiện, 300 ms
pnpm benchmark 1 10 50        # thử nhanh: số lần lặp, số sự kiện, độ trễ
```
Kết quả ghi vào `evidence/benchmark-<thời điểm>/` (`summary.json`, `runs.csv`, `notes.md`) và `evidence/<runId>/`. So sánh hai lượt bất kỳ: trang So sánh trên dashboard.

Broker ngừng giữa chừng: publication được ghi `failed` hoặc `unknown`, không báo thành công giả. Sau khi broker hoạt động lại, gửi lại với cùng event ID:
```sh
pnpm demo retry <runId>
```
Xuất nhật ký: nút **Xuất** ở trang lab (JSON hoặc CSV). Bằng lệnh thì cần token, vì mọi API đều kiểm đăng nhập; token sống 2 phút:
```sh
set -a; . ./.env; set +a
TOKEN=$(curl -s "http://127.0.0.1:$SSO_PORT/realms/campusflow/protocol/openid-connect/token" \
  -d grant_type=client_credentials -d client_id=campusflow-cli -d client_secret="$SSO_CLI_SECRET" \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).access_token')
curl -OJ -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:$API_PORT/api/v1/runs/<runId>/export?format=json"   # hoặc csv
curl -N -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:$API_PORT/api/v1/runs/<runId>/stream"                # SSE
```

## Kiểm thử
```sh
pnpm lint && pnpm typecheck && pnpm test && pnpm build
pnpm test:integration    # RabbitMQ thật, project Compose riêng `campusflow-test`
pnpm test:clean          # xóa project test và volume của nó; không đụng dữ liệu demo
```

Dừng demo: `docker compose --profile lms stop`. Xóa toàn bộ dữ liệu demo (không thể hoàn tác): `docker compose --profile lms down -v`.
