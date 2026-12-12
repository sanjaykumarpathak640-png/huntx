import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata = { title: { absolute: "Admin login · Cultural Winner Rewards" } };

// Static: the form works out its own links in the browser.
export default function RewardsLogin() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
