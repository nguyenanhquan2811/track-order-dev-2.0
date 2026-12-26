if (process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production') {
  console.error('❌ Seed script is blocked in production environment.');
  process.exit(1);
}

import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { OrderType, OrderDelivery, OrderStatus, PaymentStatus } from "@prisma/client";
import { DEFAULT_NOTIFICATION_RULES } from "../src/modules/notifications/catalog";
import { BCRYPT_MAX_PASSWORD_BYTES, PASSWORD_MIN_LENGTH, passwordByteLength } from "../src/modules/users/passwordPolicy";

const prisma = new PrismaClient();
const shouldSeedDemoData = process.env.SEED_DEMO_DATA === "true";

function getDemoPassword(): string {
  const password = process.env.SEED_DEMO_PASSWORD ?? "123456789012";
  if (
    password.length < PASSWORD_MIN_LENGTH ||
    passwordByteLength(password) > BCRYPT_MAX_PASSWORD_BYTES
  ) {
    throw new Error(
      `SEED_DEMO_PASSWORD must be at least ${PASSWORD_MIN_LENGTH} characters and no more than ${BCRYPT_MAX_PASSWORD_BYTES} UTF-8 bytes.`,
    );
  }
  return password;
}

const PERMISSIONS = [
  //Order
  { code: "order:view", description: "Xem danh sách đơn hàng", group: "order" },
  { code: "order:view:entire", description: "Xem toàn bộ đơn hàng hệ thống", group: "order" },
  { code: "order:create", description: "Tạo đơn hàng", group: "order" },
  { code: "order:update:basic", description: "Cập nhật thông tin cơ bản đơn hàng", group: "order" },
  { code: "order:update:infor", description: "Cập nhật thông tin giao hàng", group: "order" },
  { code: "order:update:status", description: "Cập nhật trạng thái đơn hàng", group: "order" },
  { code: "order:cancel", description: "Hủy đơn hàng trong phạm vi được phép", group: "order" },
  { code: "order:reopen", description: "Mở lại đơn đã hủy trong phạm vi được phép", group: "order" },
  { code: "order:update:delivery", description: "Cập nhật thông tin xe, nhận đơn và ảnh giao hàng", group: "order" },
  { code: "order:delete", description: "Xoá đơn hàng", group: "order" },
  { code: "order:view:detail", description: "Xem chi tiết đơn hàng", group: "order" },
  { code: "order:view:detail:public", description: "Tạo Link tra cứu đơn hàng công khai", group: "order" },

  //Payment
  { code: "payment:view", description: "Xem trạng thái thanh toán", group: "payment" },
  { code: "payment:view:detail", description: "Xem chi tiết thanh toán", group: "payment" },
  { code: "payment:update", description: "Cập nhật thanh toán", group: "payment" },
  { code: "payment:approve", description: "Duyệt xác nhận thanh toán", group: "payment" },
  { code: "payment:transaction:view", description: "Xem giao dịch thanh toán chuẩn hóa", group: "payment" },
  { code: "payment:transaction:raw:view", description: "Xem raw payload giao dịch thanh toán", group: "payment" },
  { code: "payment:reconcile", description: "Thực hiện đối soát thanh toán", group: "payment" },
  { code: "payment:settings:view", description: "Xem cấu hình thanh toán", group: "payment" },
  { code: "payment:settings:update", description: "Cập nhật cấu hình thanh toán", group: "payment" },

  //User
  { code: "user:view:list", description: "Xem danh sách user", group: "user" },
  { code: "user:view:detail", description: "Xem chi tiết user", group: "user" },
  { code: "user:update:infor", description: "Cập nhật thông tin user", group: "user" },
  { code: "user:reset:password", description: "Reset mật khẩu không cần passwork cũ", group: "user" },
  { code: "user:delete", description: "Xoá user", group: "user" },

  //Role
  { code: "role:view:list", description: "Xem danh sách role", group: "role" },
  { code: "role:view:detail", description: "Xem chi tiết role", group: "role" },
  { code: "role:create", description: "Tạo role", group: "role" },
  { code: "role:update", description: "Cập nhật role", group: "role" },
  { code: "role:delete", description: "Xoá role", group: "role" },

  //Audit
  { code: "order_status_history:view", description: "Xem lịch sử trạng thái đơn", group: "audit" },

  //System setting
  { code: "system_setting:view_manage", description: "Cấu hình lịch làm việc, ngày nghỉ và danh mục xe", group: "system" },

  // Production
  { code: "production:view", description: "Xem hồ sơ sản xuất", group: "production" },
  { code: "production:dashboard:view", description: "Xem tổng quan sản xuất theo phạm vi được phép", group: "production" },
  { code: "production:mark_no_stock", description: "Đánh dấu đơn thiếu hàng", group: "production" },
  { code: "production:create_cut_order", description: "Lập lệnh cắt và đổi hướng Đang cắt / Đang kéo", group: "production" },
  { code: "production:start_cutting", description: "Xác nhận bắt đầu cắt", group: "production" },
  { code: "production:finish_cutting", description: "Xác nhận đã cắt xong (Đã có hàng)", group: "production" },
  { code: "production:view_suppliers", description: "Xem và tìm kiếm nhà cung cấp sản xuất", group: "production" },
  { code: "production:create_supplier", description: "Tạo nhà cung cấp sản xuất", group: "production" },
  { code: "production:start_pulling", description: "Xác nhận đã đặt NCC và chuyển đang kéo", group: "production" },
  { code: "production:upload_receipt", description: "Tải ảnh chụp xác nhận nhập kho", group: "production" },
  { code: "production:confirm_warehouse_receipt", description: "Xác nhận nhập kho (Đã có hàng)", group: "production" },

  // Complaint
  { code: "complaint:view", description: "Xem danh sách và chi tiết phiếu khiếu nại", group: "complaint" },
  { code: "complaint:create", description: "Tạo phiếu khiếu nại trên đơn đã giao", group: "complaint" },
  { code: "complaint:update", description: "Cập nhật ghi chú và ảnh phiếu khiếu nại", group: "complaint" },
  { code: "complaint:review", description: "Tiếp nhận kiểm tra và chốt hướng xử lý khiếu nại", group: "complaint" },
  { code: "complaint:close", description: "Xác nhận đã xử lý hoặc chuyển lại kiểm tra", group: "complaint" },
  { code: "complaint:cancel", description: "Huỷ phiếu khiếu nại khi chưa đóng", group: "complaint" },
] as const;

const ROLES = [
  {
    name: "Admin",
    slug: "admin",
    description: "Quản trị viên hệ thống"
  },
  {
    name: "Sales",
    slug: "sales",
    description: "Nhân viên kinh doanh"
  },
  {
    name: "Điều phối",
    slug: "coordinator",
    description: "Điều phối và giao hàng"
  },
  {
    name: "Giao hàng",
    slug: "delivery",
    description: "Nhân viên giao hàng"
  },
  {
    name: "Kế toán",
    slug: "accountant",
    description: "Kế toán — xem thanh toán"
  },
  {
    name: "Thu Mua",
    slug: "procurement",
    description: "Xác nhận đã đặt nhà cung cấp",
  },
  {
    name: "Kho",
    slug: "warehouse",
    description: "xác nhận nhập kho",
  },
] as const;

const ROLE_PERMISSIONS: Record<(typeof ROLES)[number]["slug"], string[]> = {
  admin: PERMISSIONS.map((p) => p.code).filter((code) => code !== "production:dashboard:view"),
  sales: [
    "order:view",
    "order:create",
    "order:view:detail",
    "order:view:detail:public",
    "order:update:basic",
    "payment:view",
    "payment:view:detail",
    "payment:update",
    "order_status_history:view",
    "production:view",
    "production:create_cut_order",
    "complaint:view",
    "complaint:create",
    "complaint:update",
    "complaint:close",
    "complaint:cancel",
  ],
  coordinator: [
    "order:view",
    "order:view:detail",
    "order:update:status",
    "order:cancel",
    "order:reopen",
    "order:update:infor",
    "order:update:delivery",
    "order_status_history:view",
    "production:view",
    "production:mark_no_stock",
    "production:start_cutting",
    "production:finish_cutting",
    "complaint:view",
  ],
  delivery: [
    "order:view",
    "order:view:detail",
    "order:update:status",
    "order:update:delivery",
    "order_status_history:view",
    "complaint:view",
  ],
  accountant: [
    "order:view:entire",
    "order:view",
    "order:view:detail",
    "payment:view",
    "payment:view:detail",
    "payment:approve",
    "payment:transaction:view",
    "payment:transaction:raw:view",
    "payment:reconcile",
    "order_status_history:view",
  ],
  procurement: [
    "order:view",
    "order:view:detail",
    "production:view",
    "production:dashboard:view",
    "production:view_suppliers",
    "production:create_supplier",
    "production:start_pulling",
  ],
  warehouse: [
    "order:view",
    "order:view:detail",
    "production:view",
    "production:dashboard:view",
    "production:upload_receipt",
    "production:confirm_warehouse_receipt",
    "complaint:view",
    "complaint:review",
    "complaint:cancel",
  ],
};

const DEMO_USERS = [
  {
    name: "Admin Demo",
    phone: "0987654321",
    roleSlug: "admin",
    isActive: true,
  },
  {
    name: "Sales Demo",
    phone: "0987654322",
    roleSlug: "sales"
  },
  {
    name: "Coordinator Demo",
    phone: "0987654323",
    roleSlug: "coordinator",
  },
  {
    name: "Delivery 1",
    phone: "0987654324",
    roleSlug: "delivery",
  },
  {
    name: "Delivery 2",
    phone: "0987654325",
    roleSlug: "delivery",
  },
  {
    name: "Accountant Demo",
    phone: "0987654320",
    roleSlug: "accountant",
  },
  {
    name: "Procurement Demo",
    phone: "0987654326",
    roleSlug: "procurement",
  },
  {
    name: "Warehouse Demo",
    phone: "0987654327",
    roleSlug: "warehouse",
  },
] as const;

const HOLIDAYS = [
  { date: new Date("2026-01-01"), name: "Tết Dương lịch", isRecurring: true },
  { date: new Date("2026-04-30"), name: "Ngày Giải Phóng miền Nam", isRecurring: true },
  { date: new Date("2026-05-01"), name: "Quốc tế Lao động", isRecurring: true },
  { date: new Date("2026-09-02"), name: "Quốc khánh", isRecurring: true },
];

// random 50 order with any type of attributes and status, and create this order

const ORDERS: {
  orderCode: string;
  customerName: string;
  orderType: OrderType;
  orderDelivery: OrderDelivery;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  slaDeadline: Date;
  createdById: number;
}[] = [];

const customerNames = ["Nguyễn Anh Quân", "Lê Thị Hồng", "Phạm Văn Mạnh", "Trần Thị Lan", "Vũ Văn Hùng", "Hồ Thị Mai", "Đinh Văn Chiến", "Ngô Thị Hương", "Bùi Văn Long", "Phan Thị Nga"];
const orderTypes = [OrderType.NORMAL4, OrderType.NORMAL6, OrderType.NORMAL8, OrderType.URGENT];
const orderDeliveries = [OrderDelivery.DELIVERY, OrderDelivery.SELF_PICKUP];
const paymentStatuses = [PaymentStatus.AWAIT_APPROVAL, PaymentStatus.NOT_CONFIRMED, PaymentStatus.DEBT, PaymentStatus.PAY_LATER, PaymentStatus.CASH];
const orderStatuses = [OrderStatus.CREATED, OrderStatus.NO_STOCK, OrderStatus.PREPARING, OrderStatus.CANCELLED];

for (let i = 1; i <= 99; i++) {
  ORDERS.push({
    // randum order code with 5 digits
    orderCode: "BH" + Math.floor(Math.random() * 100000).toString().padStart(5, "0"),
    customerName: customerNames[i % customerNames.length],
    orderType: orderTypes[i % orderTypes.length],
    orderDelivery: orderDeliveries[i % orderDeliveries.length],
    paymentStatus: paymentStatuses[i % paymentStatuses.length],
    orderStatus: orderStatuses[i % orderStatuses.length],
    slaDeadline: new Date(Date.now() + (i + 1) * 3600 * 1000),
    createdById: 1,
  });
}

async function main() {
  console.log("Seeding permissions...");
  for (const permission of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { code: permission.code },
      update: permission.group === "production" ? {} : {
        description: permission.description,
        group: permission.group,
      },
      create: permission,
    });
  }

  console.log("Seeding roles...");
  const roleMap = new Map<string, number>();
  for (const role of ROLES) {
    const record = await prisma.role.upsert({
      where: { slug: role.slug },
      update: role.slug === "procurement" || role.slug === "warehouse"
        ? {}
        : { name: role.name, description: role.description },
      create: role,
    });
    roleMap.set(role.slug, record.id);
  }

  console.log("Seeding role permissions...");
  for (const [slug, codes] of Object.entries(ROLE_PERMISSIONS)) {
    const roleId = roleMap.get(slug);
    if (roleId === undefined) throw new Error(`Missing seeded role: ${slug}`);

    await prisma.$transaction(async (tx) => {
      const permissions = await tx.permission.findMany({
        where: { code: { in: codes } },
        select: { id: true },
      });
      if (permissions.length !== codes.length) throw new Error(`Invalid seed permission list: ${slug}`);

      const { count } = await tx.rolePermission.createMany({
        data: permissions.map(({ id }) => ({ roleId, permissionId: id })),
        skipDuplicates: true,
      });
      if (count > 0) {
        await tx.user.updateMany({
          where: { roleId },
          data: { authorizationVersion: { increment: 1 } },
        });
      }
    });
  }

  console.log("Seeding notification rules...");
  for (const rule of DEFAULT_NOTIFICATION_RULES) {
    const permissions = await prisma.permission.findMany({
      where: { code: { in: rule.permissionCodes } },
      select: { id: true, code: true },
    });

    if (permissions.length !== rule.permissionCodes.length) {
      console.warn(`Skipping notification rule ${rule.eventCode}: missing permission.`);
      continue;
    }

    await prisma.notificationRule.upsert({
      where: { eventCode: rule.eventCode },
      update: {},
      create: {
        eventCode: rule.eventCode,
        enabled: rule.enabled,
        permissionRequirements: {
          create: permissions.map((permission) => ({ permissionId: permission.id })),
        },
      },
    });
  }

  let demoAdminId: number | null = null;
  if (shouldSeedDemoData) {
    console.log("Seeding explicitly enabled demo users...");
    const passwordHash = await bcrypt.hash(getDemoPassword(), 12);
    for (const user of DEMO_USERS) {
      const roleId = roleMap.get(user.roleSlug);
      if (!roleId) continue;

      const record = await prisma.user.upsert({
        where: { phone_number: user.phone },
        update: {},
        create: {
          name: user.name,
          phone_number: user.phone,
          password: passwordHash,
          roleId,
          isActive: true,
        },
        select: { id: true },
      });
      if (user.roleSlug === "admin") demoAdminId = record.id;
    }
  } else {
    console.log("Skipping demo users and orders; set SEED_DEMO_DATA=true to opt in.");
  }

  console.log("Seeding holidays...");
  for (const holiday of HOLIDAYS) {
    await prisma.holidayCalendar.upsert({
      where: { date: holiday.date },
      update: { name: holiday.name, isRecurring: holiday.isRecurring },
      create: holiday,
    });
  }

  console.log("Seeding system settings...");
  const DEFAULT_SETTINGS = [
    { key: "work_days", value: "1,2,3,4,5,6" },
    { key: "work_start_time", value: "07:30" },
    { key: "work_end_time", value: "17:00" },
  ];
  for (const setting of DEFAULT_SETTINGS) {
    await prisma.systemSetting.upsert({
      where: { key: setting.key },
      update: {},
      create: setting,
    });
  }

  console.log("Seeding payment settings (flags off)...");
  await prisma.paymentSettings.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      allowOrderCreationWithoutPaymentAccount: false,
      autoApprovalEnabled: false,
      autoApprovalMaxAmount: BigInt(50_000_000),
      evidenceEnabled: false,
      evidenceDelayMinutes: 15,
    },
  });
  for (const id of ["inbox", "reconciliation", "retention"]) {
    await prisma.paymentWorkerState.upsert({
      where: { id },
      update: {},
      create: { id },
    });
  }

  if (demoAdminId !== null) {
    console.log("Seeding demo orders...");
    for (const order of ORDERS) {
      await prisma.order.upsert({
        where: { orderCode: order.orderCode },
        update: {
          customerName: order.customerName,
          orderType: order.orderType,
          orderDelivery: order.orderDelivery,
          paymentStatus: order.paymentStatus,
          orderStatus: order.orderStatus,
        },
        create: { ...order, createdById: demoAdminId },
      });
    }
  }

  console.log("Lên DB hết rồi nhá.🎉");
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
