import { headers } from "next/headers";
import { rewardsBase } from "@/lib/rewards-host";
import { LoginForm } from "./login-form";

export const metadata = { title: { absolute: "Admin login · Cultural Winner Rewards" } };

export default function RewardsLogin({ searchParams }: { searchParams: { denied?: string } }) {
  return <LoginForm base={rewardsBase(headers().get("host"))} denied={searchParams.denied === "1"} />;
}
