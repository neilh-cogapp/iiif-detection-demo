"use client";

import { Workbench } from "@/components/workbench/Workbench";

export default function Home() {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <Workbench />
    </div>
  );
}
