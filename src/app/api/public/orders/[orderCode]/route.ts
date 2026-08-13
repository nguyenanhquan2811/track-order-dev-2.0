import { NextResponse, NextRequest } from 'next/server';
import { prisma } from '@/infrastructure/db';
import { decryptOrderCode } from '@/lib/crypto';
import { PhotoType } from '@prisma/client'

// Số ngày sau khi giao thành công thì link hết hạn
const EXPIRY_DAYS = 7;

type PublicOrder = {
  orderCode: string;
  orderStatus: string;
  customerName: string;
  deliveryPerson?: { name: string } | null;
  deliveryAddress?: string | null;
  deadline: string;
  photos: { id: number; filePath: string }[];
};

/**
 * GET /api/public/orders/[orderCode]
 * Public information of an order by encrypted token.
 * - Token là orderCode đã mã hoá bằng AES-256-GCM
 * - Tự huỷ 7 ngày sau khi đơn giao thành công (DELIVERED)
 * - Chỉ hiển thị thông tin public: trạng thái, người giao, deadline, địa chỉ, ảnh
 *
 * @param request - NextRequest
 * @param params - Promise<{ orderCode: string }> (thực tế là encrypted token)
 * @returns NextResponse
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orderCode: string }> }
) {
  const { orderCode: encryptedToken } = await params;

  if (!encryptedToken) {
    return NextResponse.json(
      { error: 'Token is required' },
      { status: 400 }
    );
  }

  // 1. Giải mã token → orderCode gốc
  let orderCode: string;
  try {
    orderCode = decryptOrderCode(decodeURIComponent(encryptedToken));
  } catch {
    return NextResponse.json(
      { error: 'Link không hợp lệ hoặc đã bị thay đổi.' },
      { status: 400 }
    );
  }

  try {
    // 2. Truy vấn đơn hàng
    const order = await prisma.order.findUnique({
      where: { orderCode },
      include: {
        deliveryPerson: { select: { name: true } },
        photos: {
          select: {
            filePath: true,
            id: true,
          },
          // k được lấy ảnh có phototype là CONFIRM_RECEIPT_PAYMENT 
          where: {
            photoType: {
              notIn: [PhotoType.CONFIRM_RECEIPT_PAYMENT, PhotoType.BEFORE_DELIVERY],
            }
          }
        },
      },
    });

    if (!order) {
      return NextResponse.json(
        { error: 'Không tìm thấy đơn hàng.' },
        { status: 404 }
      );
    }

    // 3. Kiểm tra hết hạn: DELIVERED > 7 ngày
    if (order.orderStatus === 'DELIVERED') {
      const deliveredDate = order.updatedAt;
      const expiryDate = new Date(deliveredDate);
      expiryDate.setDate(expiryDate.getDate() + EXPIRY_DAYS);

      if (new Date() > expiryDate) {
        return NextResponse.json(
          { error: 'Link đã hết hạn. Đơn hàng đã giao thành công hơn 7 ngày.' },
          { status: 410 } // 410 Gone
        );
      }
    }

    // 4. Trả kết quả
    const result: PublicOrder = {
      orderCode: order.orderCode,
      orderStatus: order.orderStatus,
      customerName: order.customerName,
      deliveryPerson: order.deliveryPerson
        ? { name: order.deliveryPerson.name }
        : null,
      deliveryAddress: order.deliveryAddress ?? null,
      deadline: order.slaDeadline.toISOString(),
      photos: order.photos.map((p) => ({ id: p.id, filePath: p.filePath })),
    };

    return NextResponse.json(result);
  } catch (error) {
    console.error('Public order fetch error', error);
    return NextResponse.json(
      { error: 'Lỗi hệ thống. Vui lòng thử lại sau.' },
      { status: 500 }
    );
  }
}
