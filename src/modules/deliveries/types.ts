import { OrderStatus, PaymentStatus, OrderType, OrderDelivery, PhotoType } from "@prisma/client";

/**
 * Type cho Delivery Order (đơn được gán cho Delivery person)
 */
export interface DeliveryOrder {
    id: number;
    orderCode: string;
    customerName: string;
    orderType: OrderType;
    orderDelivery: OrderDelivery;
    orderStatus: OrderStatus;
    paymentStatus: PaymentStatus;
    deliveryAddress: string | null;
    vehicleInfo: string | null;
    slaDeadline: Date;
    createdAt: Date;
    deliveryPersonId: number | null;
    deliveryPerson?: {
        id: number;
        name: string;
        phone_number: string;
    } | null;
    photos: DeliveryPhoto[];
    statusLogs?: Array<{
        fromStatus: OrderStatus | null;
        toStatus: OrderStatus;
        note: string | null;
        createdAt: Date;
        changedBy?: { name: string } | null;
    }>;
}

/**
 * Type cho Delivery Photo
 */
export interface DeliveryPhoto {
    id: number;
    orderId: number;
    photoType: PhotoType;
    filePath: string;
    fileSize: number;
    mimeType: string;
    createdAt: Date;
}

/**
 * Params cho filter deliveries
 */
export interface DeliveryFilterParams {
    status?: OrderStatus;
    search?: string;
}

/**
 * Result type cho upload photo
 */
export interface UploadPhotoResult {
    success: boolean;
    photo?: DeliveryPhoto;
    error?: string;
}
