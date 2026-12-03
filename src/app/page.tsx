import { redirect } from "next/navigation";

// The proxy sends visitors to /log-in or /home. This is a fallback.
export default function Index() {
    redirect("/home");
}
