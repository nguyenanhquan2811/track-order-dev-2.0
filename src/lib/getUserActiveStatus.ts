import { prisma } from "@/infrastructure/db";

// Check user active status by userId from prisma
export async function getUserActiveStatus(userId: number): Promise<boolean> {
    const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { isActive: true },
    });
    return user?.isActive ?? false;
}


