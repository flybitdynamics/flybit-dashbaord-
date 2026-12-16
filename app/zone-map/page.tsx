import type { Metadata } from "next";
import { RequireAccess } from "../components/RequireAccess";
import { ZoneMapClient } from "./ZoneMapClient";

export const metadata: Metadata = {
  title: "Zone Map — FlyBit",
  description: "Check whether a point or an area is in a red, yellow or green drone zone on DigitalSky.",
};

export default function Page() {
  return (
    <RequireAccess module="zoneMap">
      <ZoneMapClient />
    </RequireAccess>
  );
}
