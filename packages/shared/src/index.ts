export interface HealthResponse { ok: boolean }
export interface DbPingResponse { ok: boolean }
export interface ApiError { ok: false; error: string }

export type StaffRole = "CONVENIOS" | "ADMISION" | "EP" | "DECANATURA" | "OSAR" | "ADMIN";

export interface TrackingQuery { trackingCode: string; dni: string }

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: StaffRole;
}
