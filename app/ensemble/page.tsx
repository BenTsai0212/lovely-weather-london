import type { Metadata } from "next";
import { EnsembleStage } from "@/components/weather/ensemble-stage";

export const metadata: Metadata = {
  title: "Lovely Weather London · Ensemble",
  description:
    "Cooperative, low-barrier London sky ensemble exploring personal agency, cross-disability comfort input, and shared resonance.",
};

export default function EnsemblePage() {
  return <EnsembleStage />;
}
