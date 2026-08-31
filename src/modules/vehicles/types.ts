export interface VehicleListItem {
  id: number;
  name: string;
  licensePlate: string;
  vehicleType: string;
  capacity: string | null;
  note: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface VehicleOption {
  id: number;
  label: string;
}
