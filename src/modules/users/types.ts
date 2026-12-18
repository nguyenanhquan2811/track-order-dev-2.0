// Types cho module Users

export type UserWithRole = {
    id: number;
    name: string;
    phone_number: string;
    isActive: boolean;
    createdAt: Date;
    role: {
        id: number;
        name: string;
        slug: string;
    } | null;
};

export type RoleOption = {
    id: number;
    name: string;
    slug: string;
};
