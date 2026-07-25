# WorkerLab Runbook

## Port bận

```powershell
Get-NetTCPConnection -LocalPort 4173 -ErrorAction SilentlyContinue
$env:PORT=4174; npm start
```

Chỉ dùng port loopback. Dừng process chiếm port nếu đó là WorkerLab cũ.

## Python sai hoặc không tìm thấy

```powershell
py -3.11 -m pip install -e ".[dev]"
$env:WORKERLAB_PYTHON=(py -3.11 -c "import sys; print(sys.executable)")
npm start
```

Xác nhận `& $env:WORKERLAB_PYTHON --version` là Python 3.11+.

## Probe lỗi

```powershell
workerlab smoke
python -m workerlab live --json
python -m workerlab context --json
Invoke-RestMethod http://127.0.0.1:4173/api/health
```

Chạy từng lệnh để tách lỗi package, live probe, context probe, HTTP. Không công khai endpoint để chẩn đoán từ xa.

## YAML hỏng

Dừng mọi `workerlab run` đang ghi cùng project. Sao chép thư mục project trước khi sửa. File state chính và backup nằm trong project; ưu tiên khôi phục backup hợp lệ, không chỉnh file đang được ghi.

```powershell
python -c "import pathlib,yaml; p=pathlib.Path('runs/demo'); [(print(f),yaml.safe_load(f.read_text(encoding='utf-8'))) for f in p.glob('*.yaml*')]"
```

Sau khôi phục: `workerlab status runs\demo`, rồi `workerlab smoke`.

## Disk đầy

```powershell
Get-PSDrive C
Get-ChildItem runs -Recurse -File | Sort-Object Length -Descending | Select-Object -First 20 FullName,Length
```

Dừng writer trước. Di chuyển/archive run cũ; không xóa state active hoặc backup gần nhất.

## Backup

Dừng writer để có snapshot nhất quán.

```powershell
$stamp=Get-Date -Format yyyyMMdd-HHmmss
Compress-Archive -Path runs,README.md,RUNBOOK.md,package.json,pyproject.toml -DestinationPath "workerlab-backup-$stamp.zip"
```

Lưu archive ngoài ổ đang vận hành. Kiểm tra mở được trước khi dọn bản cũ.

## Rollback

1. Dừng dashboard và mọi worker đang ghi.
2. Sao lưu trạng thái `runs\` hiện tại.
3. Checkout tag/commit tốt gần nhất: `git checkout <commit>`.
4. Cài lại package: `py -3.11 -m pip install -e ".[dev]"`.
5. Chạy `python -m pytest tests -q`, `npm test`, `workerlab smoke`.
6. Khởi động `npm start`; kiểm tra `/api/health`.
7. Chỉ phục hồi backup state nếu schema tương thích; giữ bản trước rollback để hoàn tác.
