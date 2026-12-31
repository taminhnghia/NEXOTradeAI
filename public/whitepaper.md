# TIM Trading Strategy — NEXO Trade AI V4.0
Ngày 31/12/2026 | Whitepaper nghiên cứu V1.0 | Không phải chiến lược đã chứng minh hiệu quả.

## 1. Mục tiêu và ràng buộc
Futures USDT-M, ký quỹ riêng (Isolated), đòn bẩy mặc định 30× trong mô phỏng. Mục tiêu ròng 5–10% vốn đầu ngày là giả thuyết nghiên cứu, không phải lợi nhuận tối thiểu bảo đảm. 10–30 chu kỳ/ngày là phạm vi mong muốn nếu có cơ hội, không phải chỉ tiêu bắt buộc. Không Martingale, không gồng lỗ, không tự bù ký quỹ.

## 2. Vốn và khối lượng
Vốn nhỏ 10–20% ký quỹ; khi lớn 2–5% hoặc 5–10%, ngưỡng vốn chưa xác định. Vốn thử nghiệm 100 USDT, ký quỹ 10 USDT, tổng vị thế tối đa 300 USDT tại 30×. Tự động vào 40/30/30 khi thuận hướng; thủ công một đợt với ký quỹ và đòn bẩy chọn riêng trên phiếu lệnh. Phí tính trên giá trị khớp. Kiểm tra khả năng chi trả ký quỹ/phí và lỗ ước tính ở SL, không bảo đảm điểm thoát trong biến động mạnh. Vốn gốc chỉ tách khỏi rủi ro futures khi thực sự được đưa ra khỏi tài khoản tương ứng.

## 3. Điểm vào
EMA5/EMA20 và RSI6 trên nến Bitget đã đóng. Một vị thế tại một thời điểm; không vào mới khi dữ liệu thiếu/quá hạn. Khớp mua theo ask và bán theo bid. Người dùng có thể dừng mở tự động hoặc mở LONG/SHORT thủ công trong chế độ tiền ảo.

## 4. Thoát
Ưu tiên SL và ngưỡng thanh lý giả định. TP sớm từ ROE 12% khi tín hiệu nến mới đổi hoặc suy yếu; nếu vị thế từng đạt ROE 15%, sau đó âm và hồi đến 5%, đóng phần còn lại nếu SL chưa đóng. TP theo % giá 3 đợt 30/30/25, giữ 15% trailing. ROE trên phần ký quỹ còn lại trước phí; P/L nhật ký ròng phí. Mục tiêu ROE 20–35% và thao tác chốt 12–19% là hành vi TIM cần nghiên cứu. Thời hạn tối đa tùy chọn, mặc định tắt vì chưa thống nhất. Không trì hoãn SL để đợi hồi.

## 5. Giới hạn phiên
Mục tiêu mặc định 5% và giới hạn lỗ 2% là cấu hình thử nghiệm, không cam kết. Tạm khóa mở lệnh mới khi đạt mục tiêu ròng hoặc lỗ phiên. Phiên mới do người dùng thao tác; chưa tự đặt lại vào nửa đêm. Khi bot tắt, vị thế ảo vẫn được quản lý nếu có báo giá và trang mở; mất kết nối dừng mở lệnh, không thể bảo đảm khớp đúng SL/TP.

## 6. Nhật ký, nghiên cứu
Từng lần vào/ra, nguồn Bot/thủ công, timestamp, cặp, chiều, giá, số lượng, phí, P/L và mã chu kỳ; lưu cục bộ, CSV. Cần kiểm định ngoài mẫu theo quy tắc V4, chi phí, funding, spread, độ sâu, drawdown, thanh lý, tỷ lệ thắng, tỷ lệ lời/lỗ. Backtest UI hiện là phiên bản quy tắc V3, không suy diễn kết quả sang V4. Không cam kết lợi nhuận.

## 7. Phân tách tiền thật
Chỉ tiền ảo theo giá Futures thật. Backend đọc tài khoản là bước chưa thực hiện; cần API chỉ đọc, secret ở runtime máy chủ, xác định loại tài khoản Classic/UTA, không gửi secret qua chat. Không được cấp quyền rút/chuyển; kết nối và kiểm thử tài khoản thật phải riêng biệt. Không có worker 24/7 hoặc cơ chế đặt lệnh tiền thật ở bản này.
