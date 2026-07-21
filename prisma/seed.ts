import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const PERMISSIONS = [
  //Order
  { code: "order:view", description: "Xem danh sách đơn hàng", group: "order" },
  { code: "order:create", description: "Tạo đơn hàng", group: "order" },
  { code: "order:update:infor", description: "Cập nhật thông tin giao hàng", group: "order" },
  { code: "order:update:status", description: "Cập nhật trạng thái đơn hàng", group: "order" },
  { code: "order:update:delivery", description: "Cập nhật ảnh giao hàng", group: "order" },
  { code: "order:delete", description: "Xoá đơn hàng", group: "order" },
  { code: "order:view:detail", description: "Xem chi tiết đơn hàng", group: "order" },
  { code: "order:view:detail:public", description: "Xem chi tiết đơn công khai", group: "order" },

  //Payment
  { code: "payment:view", description: "Xem trạng thái thanh toán", group: "payment" },
  { code: "payment:view:detail", description: "Xem chi tiết thanh toán", group: "payment" },
  { code: "payment:update", description: "Cập nhật thanh toán", group: "payment" },
  { code: "payment:approve", description: "Duyệt xác nhận thanh toán", group: "payment" },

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
  { code: "system_setting:view_manage", description: "Cấu hình lịch làm việc và ngày nghỉ", group: "system" },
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
    description: "Điều phối kho và giao hàng"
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
] as const;

const ROLE_PERMISSIONS: Record<(typeof ROLES)[number]["slug"], string[]> = {
  admin: PERMISSIONS.map((p) => p.code),
  sales: [
    "order:view",
    "order:create",
    "order:view:detail",
    "payment:view",
    "payment:view:detail",
    "payment:update",
    "order_status_history:view",
  ],
  coordinator: [
    "order:view",
    "order:view:detail",
    "order:update:status",
    "order:update:infor",
    "order_status_history:view",
  ],
  delivery: [
    "order:view",
    "order:view:detail",
    "order:update:status",
    "order:update:delivery",
    "order_status_history:view",
  ],
  accountant: [
    "order:view",
    "order:view:detail",
    "payment:view",
    "payment:view:detail",
    "payment:approve",
    "order_status_history:view",
  ],
};

const DEMO_USERS = [
  {
    name: "Admin Demo",
    phone: "0987654321",
    password: "123456",
    roleSlug: "admin"
  },
  {
    name: "Sales Demo",
    phone: "0987654322",
    password: "123456",
    roleSlug: "sales"
  },
  {
    name: "Coordinator Demo",
    phone: "0987654323",
    password: "123456",
    roleSlug: "coordinator",
  },
  {
    name: "Delivery Demo",
    phone: "0987654324",
    password: "123456",
    roleSlug: "delivery",
  },
  {
    name: "Accountant Demo",
    phone: "0987654325",
    password: "123456",
    roleSlug: "accountant",
  },
] as const;

const HOLIDAYS = [
  { date: new Date("2026-01-01"), name: "Tết Dương lịch", isRecurring: true },
  { date: new Date("2026-04-30"), name: "Ngày Giải Phóng miền Nam", isRecurring: true },
  { date: new Date("2026-05-01"), name: "Quốc tế Lao động", isRecurring: true },
  { date: new Date("2026-09-02"), name: "Quốc khánh", isRecurring: true },
];

async function main() {
  console.log("Seeding permissions...");
  for (const permission of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { code: permission.code },
      update: {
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
      update: { name: role.name, description: role.description },
      create: role,
    });
    roleMap.set(role.slug, record.id);
  }

  console.log("Seeding role permissions...");
  for (const [slug, codes] of Object.entries(ROLE_PERMISSIONS)) {
    const roleId = roleMap.get(slug);
    if (!roleId) continue;

    await prisma.rolePermission.deleteMany({ where: { roleId } });

    for (const code of codes) {
      const permission = await prisma.permission.findUnique({ where: { code } });
      if (!permission) continue;

      await prisma.rolePermission.create({
        data: { roleId, permissionId: permission.id },
      });
    }
  }

  console.log("Seeding demo users...");
  for (const user of DEMO_USERS) {
    const roleId = roleMap.get(user.roleSlug);
    if (!roleId) continue;

    const passwordHash = await bcrypt.hash(user.password, 12);

    await prisma.user.upsert({
      where: { phone_number: user.phone },
      update: {
        name: user.name,
        password: passwordHash,
        roleId,
        isActive: true,
      },
      create: {
        name: user.name,
        phone_number: user.phone,
        password: passwordHash,
        roleId,
      },
    });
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
