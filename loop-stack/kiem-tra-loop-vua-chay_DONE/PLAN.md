# Loop Plan
## Mode
audit
## Goal
Kiểm tra LoopLab vừa chạy có đúng quy trình, receipt, stop reason, commit và state hay không
## Stop Condition
all tasks in loop-stack/kiem-tra-loop-vua-chay/PLAN.md checked
## Budget
20 turns
## Git Integration
yes
## Tasks

### 1. [x] [G1] Audit artifact, state và stop receipt
- Chỉ đọc `PLAN.md`, `STATUS.md`, `MEMORY.md`, `RESEARCH.md`, `TOOLS.md`, `AGENTS.md` cùng artifact/receipt liên quan nếu tồn tại.
- Đối chiếu goal, stop condition, task progress, heartbeat, blocker, stop reason và receipt; ghi rõ bằng chứng theo đường dẫn/dòng hoặc báo thiếu.
- Không tạo receipt thay thế, không sửa source/state trong lúc kiểm tra.
- Hoàn tất khi có kết luận PASS/FAIL/UNKNOWN cho tính nhất quán artifact–state–stop receipt.

### 2. [x] [G2] Audit Git, commit và phạm vi thay đổi
- Chạy các probe Git read-only trong `TOOLS.md`: `git status --short`, `git log -1 --format=fuller`, `git show --stat --oneline HEAD`, `git diff -- loop-stack/kiem-tra-loop-vua-chay`, `git diff --check`.
- Xác minh commit được khai báo có tồn tại, nội dung đúng phạm vi loop, không lẫn source ngoài yêu cầu; phân biệt thay đổi committed, staged, unstaged, untracked.
- Không checkout, reset, add, commit, stash hoặc sửa working tree.
- Hoàn tất khi có kết luận PASS/FAIL/UNKNOWN cho commit và scope, kèm hash/diff evidence.

### 3. [x] [G3] Audit verification hiện tại và CI
- Đọc cấu hình/script hiện có (`pyproject.toml`, `package.json`, workflow CI nếu có); chỉ chạy các lệnh kiểm chứng read-only phù hợp trong `TOOLS.md`.
- Ưu tiên test/probe không ghi source; ghi command, exit code, số test và lỗi nguyên văn. Với server/probe, chỉ dùng loopback; không để lại process mới.
- Không cài dependency, không auto-fix, không sửa snapshot/artifact/source. Lệnh có nguy cơ ghi file phải bỏ qua và nêu lý do.
- Hoàn tất khi có kết luận PASS/FAIL/UNKNOWN cho current verification và CI, phân biệt kết quả chạy tại máy với trạng thái CI quan sát được.

### 4. [x] [G1][G2][G3] Tổng hợp verdict và report cuối
- Tổng hợp bằng chứng từ task 1–3; không suy diễn phần chưa quan sát.
- Phát hành verdict chung `PASS`, `FAIL` hoặc `INCONCLUSIVE`; liệt kê gate verdict, finding, mức ảnh hưởng, bằng chứng, blocker và hành động khuyến nghị.
- Xác nhận audit read-only, source không đổi; đối chiếu lại stop condition trước khi đóng loop.
- Hoàn tất khi report cuối đủ truy vết tới evidence và nêu rõ stop reason/receipt hiện có hoặc còn thiếu.
