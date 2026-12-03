import { notFound } from "next/navigation";
import { DirectionA } from "@/components/hourswise/directions/direction-a";
import { DirectionB } from "@/components/hourswise/directions/direction-b";
import { DirectionC } from "@/components/hourswise/directions/direction-c";

/** Visual direction review (development only). */
const DIRECTIONS = { a: DirectionA, b: DirectionB, c: DirectionC } as const;

export default async function DirectionPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    const Direction = DIRECTIONS[id as keyof typeof DIRECTIONS];
    if (!Direction) notFound();
    return <Direction />;
}
