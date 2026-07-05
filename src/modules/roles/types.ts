// Types cho module Roles

export type PermissionItem = {
    id: number;
    code: string;
    description: string | null;
    group: string;
};

export type PermissionsByGroup = {
    [group: string]: PermissionItem[];
};

export type RoleWithDetails = {
    id: number;
    name: string;
    slug: string;
    description: string | null;
    createdAt: Date;
    updatedAt: Date;
    _count: {
        users: number;
    };
    rolePermissions: {
        permission: PermissionItem;
    }[];
};
