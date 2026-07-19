import { auth } from "@/infrastructure/auth";
import { NextResponse } from "next/server";
import { getUserActiveStatus } from "@/lib/getUserActiveStatus";

export async function GET() {
    const session = await auth();

    // Nếu không có session thì coi là không active
    if (!session?.user?.id) {
        return NextResponse.json({ active: false });
    }

    // Query DB để lấy trạng thái realtime (tránh JWT cũ bị cache)
    const isActive = await getUserActiveStatus(session.user.id as number);
    return NextResponse.json({ active: isActive });
}