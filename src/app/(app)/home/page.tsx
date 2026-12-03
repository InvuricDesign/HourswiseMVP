import { HomeEmpty } from "@/components/hourswise/empty-screens";
import { getCurrentUser } from "@/server/auth/service";

export default async function HomePage() {
    const user = await getCurrentUser();
    const firstName = user?.fullName?.split(" ")[0] ?? null;
    return <HomeEmpty firstName={firstName} />;
}
