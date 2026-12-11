import { redirect } from "next/navigation";

/** The home page is the campaigns list (the old generations table moved to the Ad Wizard at /wizard). */
export default function Home() {
  redirect("/campaigns");
}
