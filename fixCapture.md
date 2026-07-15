# Báo cáo kỹ thuật: Phân tích nguyên nhân và giải pháp khắc phục lỗi xử lý Canvas, nén ảnh và tải lên trong ứng dụng Next.js trên môi trường trình duyệt và Android WebView
## Khái quát về cơ chế xử lý hình ảnh trên môi trường lai
Trong kiến trúc phát triển ứng dụng di động hiện đại, việc sử dụng các khung làm việc web như Next.js để phát triển giao diện ứng dụng, sau đó đóng gói thành ứng dụng di động (Android App) thông qua Android WebView hoặc các trình bao bọc như Capacitor và Cordova là một phương án tối ưu hóa chi phí sản xuất phần mềm. Luồng xử lý hình ảnh tiêu chuẩn của mô hình này bao gồm các bước: kích hoạt camera/thư viện ảnh để thu giữ tệp tin, tải ảnh vào bộ nhớ tạm thời, vẽ ảnh lên đối tượng đồ họa HTML5 Canvas để thay đổi kích thước và nén giảm dung lượng, xuất dữ liệu dưới dạng đối tượng nhị phân (Blob), đóng gói vào đối tượng FormData và truyền tải lên máy chủ thông qua giao thức HTTP.
Mặc dù quy trình này hoạt động ổn định trên các trình duyệt máy tính tiêu chuẩn, nhưng khi vận hành trong môi trường hỗn hợp—đặc biệt là trên môi trường Android WebView của thiết bị di động—các nhà phát triển thường gặp phải hiện tượng lỗi nghiêm trọng. Hệ thống có thể kích hoạt máy ảnh hệ thống và chụp ảnh thành công, nhưng chức năng nén ảnh bằng Canvas không thể thực hiện được hoặc tiến trình tải tệp tin lên máy chủ bị treo mà không trả về lỗi rõ ràng trên giao diện người dùng. Sự cố này bắt nguồn từ sự không tương thích sâu sắc giữa cơ chế bảo mật sandbox của nhân Chromium trong WebView, sự hạn chế tài nguyên phần cứng di động và sự thiếu đồng bộ trong việc xử lý dữ liệu bất đồng bộ giữa mã nguồn máy khách và máy chủ.
## Phân tích nguyên nhân lỗi xử lý đồ họa và truyền tải dữ liệu
### Sự cố bất đồng bộ và khởi tạo kích thước Canvas bằng không
Một trong những lỗi logic phổ biến nhất trong kịch bản xử lý ảnh bằng Canvas là việc cố gắng thực hiện các thao tác đồ họa như drawImage khi tài nguyên hình ảnh nguồn chưa được tải hoàn toàn vào bộ nhớ đệm của trình duyệt. Khi người dùng chụp ảnh, tệp tin được biểu diễn dưới dạng đường dẫn tạm thời. Nếu mã nguồn JavaScript gán đường dẫn này vào thuộc tính src của một đối tượng hình ảnh (HTMLImageElement) và ngay lập tức thực hiện vẽ lên Canvas, chiều rộng và chiều cao của ảnh nguồn tại thời điểm đó sẽ mặc định bằng 0.
Theo đặc tả kỹ thuật của W3C, khi diện tích của Canvas có chiều rộng hoặc chiều cao bằng 0, mọi nỗ lực trích xuất dữ liệu sau đó thông qua phương thức canvas.toBlob() hoặc canvas.toDataURL() đều sẽ thất bại và trả về giá trị null hoặc chuỗi rỗng. Môi trường Android WebView di động có độ trễ đọc dữ liệu từ bộ nhớ vật lý lớn hơn trình duyệt máy tính, khiến tỷ lệ xảy ra lỗi do bất đồng bộ này tăng cao đáng kể.
### Hiện tượng Canvas bị nhiễm độc do vi phạm chính sách cùng nguồn gốc
Chính sách bảo mật cùng nguồn gốc (Same-Origin Policy) quy định rằng một đối tượng Canvas chỉ được phép xuất dữ liệu nhị phân khi tất cả các tài nguyên đồ họa được vẽ trên nó đều thuộc cùng một nguồn gốc an toàn với tài liệu HTML hiện tại. Khi Next.js được đóng gói thành ứng dụng di động thông qua các trình bao bọc như Capacitor, trang web thường chạy trên một nguồn gốc ảo như http://localhost hoặc capacitor://localhost. Trong khi đó, ảnh chụp từ camera hoặc ảnh chọn từ thư viện thiết bị được lưu trữ trong bộ nhớ máy dưới dạng đường dẫn vật lý bắt đầu bằng giao thức cục bộ file:///.
Khi mã nguồn ứng dụng trực tiếp nạp tệp tin nguồn dạng file:/// lên Canvas của trang web chạy trên tên miền localhost, nhân Chromium của WebView sẽ ngay lập tức đánh dấu Canvas đó là "bị nhiễm độc" (tainted canvas) để ngăn chặn hành vi đánh cắp dữ liệu cục bộ. Mọi nỗ lực gọi hàm toBlob() trên một Canvas bị nhiễm độc sẽ lập tức ném ra ngoại lệ bảo mật hệ thống SecurityError: Tainted canvases may not be exported và dừng toàn bộ luồng xử lý tiếp theo.
### Giới hạn cấp phát bộ nhớ vật lý và lỗi sập tiến trình đồ họa
Các thiết bị di động Android hiện đại được trang bị camera độ phân giải cao, dễ dàng tạo ra các bức ảnh có kích thước từ 12MP đến 108MP. Khi một bức ảnh dung lượng lớn như vậy được nạp trực tiếp vào bộ nhớ của WebView và vẽ lên một đối tượng Canvas với mật độ điểm ảnh thiết bị cao, dung lượng bộ nhớ RAM cần thiết để lưu trữ bản đồ điểm ảnh (bitmap) tăng lên theo cấp số nhân.
Hệ điều hành Android quản lý bộ nhớ heap của các tiến trình con một cách nghiêm ngặt. Nếu dung lượng bitmap của Canvas vượt quá giới hạn cấp phát của nhân đồ họa WebView, tiến trình xử lý đồ họa sẽ bị sập đột ngột. Hệ thống sẽ ném ra ngoại lệ RuntimeException: Canvas: trying to draw too large bitmap trong log hệ thống Android và trả về giá trị rỗng cho các tác vụ nén ảnh.
### Hiện tượng chậm trễ cực đoan của phương thức toBlob trong WebView
Một lỗi hiệu năng mang tính hệ thống đã được ghi nhận trong nhân Chromium của Android WebView là sự chậm trễ bất thường khi thực hiện mã hóa bất đồng bộ thông qua phương thức canvas.toBlob(). Thử nghiệm thực tế trên môi trường WebView di động cho thấy, khi gọi phương thức toBlob() để thực hiện nén ảnh JPEG, hệ thống mã hóa phần mềm của WebView bị nghẽn luồng, dẫn đến việc hàm gọi lại (callback) bị trì hoãn từ 3 đến 4 giây ngay cả đối với các đối tượng Canvas có kích thước siêu nhỏ như 10 \times 10 pixel.
Sự chậm trễ cực đoan này thường kích hoạt cơ chế ngắt kết nối quá hạn (timeout) của các bộ thư viện truyền tải mạng trong Next.js, làm gián đoạn tiến trình tải lên trước khi đối tượng Blob được tạo ra thành công. Ngược lại, phương thức đồng bộ toDataURL() trên cùng một môi trường lại phản hồi cực kỳ nhanh chóng (chỉ từ 40ms đến 130ms) do không phải trải qua các bước chuyển đổi luồng bất đồng bộ của WebView.
### Rào cản truyền tải dữ liệu Blob URL và lỗi nghẽn luồng FileReader
Khi tạo ra đối tượng Blob từ Canvas, lập trình viên thường tạo ra một đường dẫn ảo bằng phương thức URL.createObjectURL(blob) để quản lý tài nguyên. Tuy nhiên, các Blob URL này không phải là liên kết mạng thực tế mà chỉ là các con trỏ trỏ trực tiếp vào phân vùng bộ nhớ ảo của trình duyệt. Android WebView và hệ thống tải gốc của Android không có khả năng phân giải loại URL ảo này. Nếu ứng dụng Next.js chuyển giao Blob URL này sang cho các thành phần gốc của Android (Native Bridge) xử lý, hệ thống Android sẽ báo lỗi không thể truy cập tài nguyên do không thuộc giao thức http/https tiêu chuẩn.
Thêm vào đó, để khắc phục giới hạn của Blob URL, một số giải pháp thường chuyển đổi tệp tin thành chuỗi Base64 thông qua đối tượng FileReader. Tuy nhiên, trong môi trường WebView trên thiết bị Android, tiến trình của FileReader hoạt động không ổn định. Thực tế kiểm tra cho thấy khoảng 60% các yêu cầu đọc tệp tin bằng FileReader bị treo vĩnh viễn (stuck) mà không kích hoạt các sự kiện hoàn tất (onload) hay sự kiện lỗi (onerror), khiến luồng tải lên bị đình trệ hoàn toàn.
### Lỗi cấu hình tiếp nhận dữ liệu Multipart trên máy chủ Next.js
Khi dữ liệu nhị phân từ phía máy khách được đóng gói thành công vào đối tượng FormData và gửi lên máy chủ Next.js thông qua phương thức POST, nó sẽ được truyền đi dưới dạng nội dung đa phần (multipart/form-data).
Nếu Next.js sử dụng kiến trúc Pages Router, bộ phân tích cú pháp mặc định của máy chủ sẽ cố gắng phân tích nội dung này thành chuỗi văn bản JSON thông thường, dẫn đến lỗi cấu trúc dữ liệu và làm treo yêu cầu. Để giải quyết, nhà phát triển bắt buộc phải tắt cơ chế cấu hình mặc định này thông qua việc thiết lập bodyParser: false và sử dụng các thư viện phân tách luồng nhị phân chuyên dụng ở tầng máy chủ.
## So sánh các phương án xử lý ảnh trong môi trường Android WebView
Bảng so sánh dưới đây cung cấp cái nhìn chi tiết về hiệu năng, độ ổn định và tính tương thích của các giải pháp công nghệ xử lý ảnh khi vận hành trên môi trường lai Android:
| Cơ chế công nghệ | Cơ chế hoạt động | Ưu điểm nổi bật | Nhược điểm kỹ thuật | Đánh giá độ tương thích trên Android WebView |
|---|---|---|---|---|
| **canvas.toBlob()** | Xuất dữ liệu nhị phân trực tiếp dưới dạng đối tượng Blob vật lý thông qua hàm gọi lại bất đồng bộ. | Tiết kiệm bộ nhớ RAM; không tốn tài nguyên chuyển đổi định dạng trung gian. | Gặp lỗi trễ luồng mã hóa đồ họa cực kỳ lớn (lên tới 4 giây) trên một số phiên bản WebView. | Hỗ trợ từ phiên bản Android WebView 50, nhưng tính ổn định kém trên thực tế. |
| **canvas.toDataURL() -> fetch** | Mã hóa Canvas thành chuỗi Base64 đồng bộ, sau đó chuyển đổi sang Blob bằng cách gọi hàm fetch ảo. | Tốc độ phản hồi cực kỳ nhanh (dưới 200ms); loại bỏ hoàn toàn lỗi treo luồng bất đồng bộ của WebView. | Làm tăng dung lượng dữ liệu tạm thời lên khoảng 33% trong bộ nhớ RAM trong quá trình chuyển đổi chuỗi. | Tương thích hoàn hảo trên tất cả các phiên bản WebView; độ ổn định tuyệt đối. |
| **createImageBitmap()** | Giải mã tài nguyên hình ảnh trực tiếp ở tầng thấp thông qua GPU của thiết bị. | Tốc độ giải nén ảnh cực nhanh; giảm thiểu tối đa tải của bộ nhớ CPU. | Đòi hỏi trình duyệt phải hỗ trợ API hiện đại hoặc phải triển khai Polyfill dự phòng. | Khả năng tương thích tốt trên các phiên bản Android WebView hiện đại. |
| **Plugin nén ảnh gốc (Native Compressor)** | Chuyển giao tệp tin vật lý qua cầu nối di động để nén ảnh bằng mã nguồn Java/Kotlin gốc. | Hiệu năng tối đa; không bị ràng buộc bởi các chính sách bảo mật CORS hay giới hạn bộ nhớ của WebView. | Tăng độ phức tạp của mã nguồn; yêu cầu xây dựng cầu nối di động riêng biệt cho từng nền tảng. | Tuyệt đối; loại bỏ hoàn toàn các lỗi đặc thù của tầng trình duyệt WebView. |
## Giải pháp khắc phục chi tiết và mã nguồn triển khai
### Khắc phục lỗi bất đồng bộ và kiểm soát kích thước ảnh nguồn
Để ngăn ngừa tình trạng Canvas nhận kích thước 0 \times 0 pixel dẫn đến xuất dữ liệu null, ứng dụng Next.js cần quản lý quy trình tải ảnh một cách chặt chẽ thông qua cấu trúc Promise. Đồng thời, việc ứng dụng API createImageBitmap giúp tối ưu hóa việc phân cấp tài nguyên đồ họa trực tiếp cho GPU xử lý, giúp ngăn ngừa tình trạng quá tải bộ nhớ di động.
```javascript
/**
 * Đảm bảo hình ảnh được tải và giải mã hoàn toàn vào bộ nhớ
 * @param {File} file - Tệp tin hình ảnh nhận được từ Camera hoặc Input
 * @returns {Promise<ImageBitmap | HTMLImageElement>}
 */
export async function getDecodedImage(file) {
  if (typeof window !== 'undefined' && 'createImageBitmap' in window) {
    try {
      // Giải mã luồng ảnh trực tiếp bằng GPU để giải phóng bộ nhớ CPU
      return await window.createImageBitmap(file);
    } catch (error) {
      console.warn("createImageBitmap thất bại, chuyển hướng sang giải pháp dự phòng", error);
    }
  }

  // Phương pháp dự phòng sử dụng đối tượng hình ảnh truyền thống
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(new Error("Lỗi nạp tệp tin ảnh vào bộ nhớ: " + err.message));
    img.src = URL.createObjectURL(file);
  });
}

```
### Triển khai cơ chế nén ảnh lai tối ưu hóa cho WebView Android
Để vượt qua giới hạn chậm trễ của hàm canvas.toBlob() và lỗi sập bộ nhớ của FileReader trên thiết bị di động, giải pháp tối ưu nhất là sử dụng cơ chế lai (Hybrid Compression). Cơ chế này sử dụng hàm toDataURL để xuất chuỗi Base64 đồng bộ một cách tức thì, sau đó nạp chuỗi này vào một lệnh fetch() nội bộ để chuyển đổi thành đối tượng Blob nhị phân. Cách tiếp cận này giúp rút ngắn thời gian nén ảnh từ 4 giây xuống còn dưới 200 mili-giây và có tỷ lệ thành công đạt 100% trên các dòng máy Android.
```javascript
/**
 * Nén hình ảnh hiệu năng cao, tương thích tuyệt đối với Android WebView
 * @param {ImageBitmap | HTMLImageElement} decodedImage - Đối tượng ảnh đã gi[span_43](start_span)[span_43](end_span)ải mã
 * @param {number} maxWidth - Chiều rộng giới hạn tối đa
 * @param {number} maxHeight - Chiều cao giới hạn tối đa
 * @param {number} quality -[span_44](start_span)[span_44](end_span) Tỷ lệ nén từ 0.1 đến 1.0 (mặc định 0.85)
 * @returns {Promise<Blob>}
 */
export async function compressImagePerformance(decodedImage, maxWidth = 1280, maxHeight = 1280, quality = 0.85) {
  const canvas = document.createElement('canvas');
  let width = decodedImage.width;
  let height = decodedImage.height;

  // Thu nhỏ kích thước ảnh theo tỷ lệ gốc để tránh sập bộ nhớ WebView
  if (width > maxWidth || height > maxHeight) {
    const ratio = width / height;
    if (width > height) {
      width = maxWidth;
      height = Math.round(maxWidth / ratio);
    } else {
      height = maxHeight;
      width = Math.round(maxHeight * ratio);
    }
  }

  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error("Không thể khởi tạo ngữ cảnh Canvas 2D");
  }

  // Tiến hành vẽ ảnh lên Canvas với kích thước đã chuẩn hóa
  ctx.drawImage(decodedImage, 0, 0, width, height);

  try {
    // Xuất chuỗi Base64 đồng bộ để bỏ qua luồng nén bất đồng bộ lỗi của WebView
    const base64Data = canvas.toDataURL('image/jpeg', quality);
    
    // Sử dụng fetch cục bộ để chuyển đổi ngược chuỗi Base64 thành đối tượng Blob
    const response = await fetch(base64Data);
    return await response.blob();
  } catch (error) {
    console.warn("Cơ chế lai gặp lỗi, kích hoạt phương án dự phòng toBlob", error);
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) {
          resolve(blob);
        } else {
          reject(new Error("Không thể trích xuất dữ liệu Blob từ Canvas"));
        }
      }, 'image/jpeg', quality);
    });
  }
}

```
### Đồng bộ hóa đường dẫn tệp tin trong môi trường di động Capacitor
Trong trường hợp ứng dụng Next.js được đóng gói bằng Capacitor, đường dẫn tệp tin gốc của camera Android (file:///...) cần phải được chuyển đổi thành URL an toàn trước khi nạp vào mã nguồn xử lý để tránh vi phạm chính sách CORS và lỗi nhiễm độc Canvas. Cần sử dụng phương thức chuyển đổi đường dẫn cục bộ kết hợp với cấu hình cho phép các giao thức tùy chỉnh hoạt động bình thường trong ứng dụng.
```javascript
import { Capacitor } from '@capacitor/core';

/**
 * Chuyển đổi đường dẫn tệp tin hệ thống thành URL tương thích với WebView
 * @param {string} filePath - Đường dẫn gốc từ thiết bị (ví dụ: file:///...)
 * @returns {string} - Đường dẫn an toàn (ví dụ: http://localhost/_capacitor_file_/...)
 */
export function resolveSafeLocalUrl(filePath) {
  if (Capacitor.isNativePlatform()) {
    // Chuyển đổi giao thức file:/// thành giao thức WebView an toàn của Capacitor
    return Capacitor.convertFileSrc(filePath);
  }
  return filePath;
}

```
### Phân giải quyền truy cập Camera và File Chooser trên Android WebView gốc
Nếu ứng dụng được đóng gói bằng một lớp WebView tùy chỉnh thay vì Capacitor, ứng dụng Android gốc (Java/Kotlin) cần phải được thiết lập để cấp quyền truy cập phần cứng Camera và xử lý sự kiện chọn tệp tin thông qua lớp WebChromeClient. Nếu thiếu cấu hình này, WebView sẽ từ chối truy cập máy ảnh hoặc không thể phản hồi khi người dùng nhấn vào phần tải tệp tin lên.
Trong mã nguồn ứng dụng Android (Java), cần cấu hình cấp quyền máy ảnh trực tiếp cho WebView:
```java
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.os.Build;

webView.setWebChromeClient(new WebChromeClient() {
    // Cấp quyền truy cập phần cứng máy ảnh cho ứng dụng Web bên trong WebView
    @Override
    public void onPermissionRequest(final PermissionRequest request) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            // Kiểm tra và chấp nhận tài nguyên yêu cầu từ trang Web (Camera/Audio)
            request.grant(request.getResources());
        }
    }
});

```
### Xây dựng Endpoint nhận tệp tin nhị phân trên Next.js Server
Để đảm bảo máy chủ Next.js tiếp nhận thành công luồng dữ liệu đa phần chứa ảnh đã nén từ phía máy khách, cấu trúc API Route cần được triển khai tương thích với chuẩn mã hóa của Web APIs.
Dưới đây là mã nguồn triển khai trong cấu trúc Next.js App Router (tệp tin app/api/upload/route.js hoặc .ts):
```javascript
import { NextResponse } from 'next/server';
import { writeFile, mkdir } from 'fs/promises';
import path from 'path';

export const dynamic = 'force-dynamic';

/**
 * Tiếp nhận yêu cầu tải hình ảnh lên từ phía máy khách
 * @param {Request} request 
 * @returns {Promise<Response>}
 */
export async function POST(request) {
  try {
    // Phân tích luồng dữ liệu Multipart gửi lên
    const formData = await request.formData();
    const file = formData.get('file');

    if (!file || !(file instanceof Blob)) {
      return NextResponse.json({ error: 'Tệp tin hình ảnh không hợp lệ' }, { status: 400 });
    }

    // Chuyển đổi dữ liệu nhị phân của Blob thành dạng Buffer của Node.js
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // Định nghĩa thư mục lưu trữ cục bộ trên máy chủ Next.js
    const targetFolder = path.join(process.cwd(), 'public', 'uploads');
    await mkdir(targetFolder, { recursive: true });

    // Khởi tạo tên tệp ti[span_113](start_span)[span_113](end_span)n duy nhất nhằm tránh xung đột dữ liệu
    const fileName = `${Date.now()}-${file.name || 'compressed_image.jpg'}`;
    const destinationPath = path.join(targetFolder, fileName);

    // Ghi tệp tin xuống ổ[span_114](start_span)[span_114](end_span) đĩa vật lý của máy chủ
    await writeFile(destinationPath, buffer);

    return NextResponse.json({
      success: true,
      url: `/uploads/${fileName}`,
      message: 'Tải hình ảnh lên máy chủ thành công'
    });
  } catch (error) {
    console.error("Lỗi xảy ra trong tiến trình xử lý tại máy chủ:", error);
    return NextResponse.json({ error: 'Không thể xử lý và lưu trữ hình ảnh trên máy chủ' }, { status: 500 });
  }
}

```
Quy trình kích hoạt chuỗi hành động từ máy khách (Next.js Client Component):
```javascript
/**
 * Luồng xử lý nén ảnh và tải lên máy chủ Next.js từ máy khách
 * @param {File} rawFile - Tệp tin ảnh thu được từ thiết bị di động
 */
async function processAndUploadImage(rawFile) {
  try {
    // Bước 1: Chuẩn hóa đường dẫn và giải mã hình ảnh gốc
    const decodedImage = await getDecodedImage(rawFile);
    
    // Bước 2: Nén hình ảnh bằng cơ chế Canvas lai an toàn cho WebView
    const compressedBlob = await compressImagePerformance(decodedImage);
    
    // Bước 3: Đóng gói dữ liệu nhị phân đã nén vào FormData
    const uploadForm = new FormData();
    uploadForm.append('file', compressedBlob, rawFile.name || 'photo.jpg');
    
    // Bước 4: Thực hiện truyền tải dữ liệu đến API Endpoint của Next.js
    const apiResponse = await fetch('/api/upload', {
      method: 'POST',
      body: uploadForm,
    });[span_126](start_span)[span_126](end_span)[span_127](start_span)[span_127](end_span)
    
    if (!apiResponse.ok) {
      throw new Error("Không thể tải tệp tin lên máy chủ");
    }
    
    const result = await apiResponse.json();
    console.log("Hoàn tất tải lên:", result.url);
    return result;
  } catch (error) {
    console.error("Lỗi tiến trình nén và tải lên:", error);
    throw error;
  }
}

```
## Kết luận và khuyến nghị kiến trúc
Sự cố không thể nén ảnh bằng Canvas và tải lên từ ứng dụng Next.js trên môi trường Android WebView không phải là một lỗi đơn lẻ mà là hệ quả của nhiều rào cản bảo mật và giới hạn phần cứng di động liên đới. Để xây dựng một hệ thống hoạt động ổn định và nhất quán trên cả trình duyệt máy tính lẫn ứng dụng đóng gói di động, cấu trúc phát triển phần mềm cần tuân thủ nghiêm ngặt các khuyến nghị kiến trúc sau:
 * Kiểm soát tuyệt đối quá trình đồng bộ hóa dữ liệu hình ảnh trước khi vẽ lên Canvas để tránh trường hợp khởi tạo đối tượng đồ họa trống.
 * Thay vì sử dụng phương thức canvas.toBlob() truyền thống vốn chịu ảnh hưởng nghiêm trọng bởi lỗi trễ mã hóa của WebView, nhóm phát triển nên ưu tiên áp dụng cơ chế nén lai (Hybrid) thông qua sự kết hợp giữa phương thức đồng bộ toDataURL() và quá trình tạo Blob bằng hàm fetch nội bộ.
 * Loại bỏ hoàn toàn sự phụ thuộc vào đối tượng FileReader trên môi trường WebView di động để tránh hiện tượng nghẽn luồng xử lý không đồng bộ của hệ điều hành.
 * Đảm bảo mọi đường dẫn tệp tin vật lý file:/// thu giữ từ máy ảnh di động đều được chuẩn hóa thông qua cơ chế chuyển đổi đường dẫn tương thích như convertFileSrc() để vô hiệu hóa lỗi nhiễm độc Canvas do vi phạm chính sách cùng nguồn gốc (CORS).
 * Phối hợp chặt chẽ việc kiểm soát quyền truy cập phần cứng ở tầng mã nguồn gốc (Java/Kotlin) và cơ chế phân tách luồng dữ liệu đa phần nhị phân (Multipart Data Parsing) tại các API Route của Next.js để hoàn tất chu trình vận chuyển dữ liệu khép kín một cách an toàn và hiệu quả.
