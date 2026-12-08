/** Where to email for drone show permission, by state and union territory.
 *
 *  Taken from "India Drone Permission Email Directory: correct emails only"
 *  (checked 8 December 2026). Red Zone applications go to MoCA's SDIT
 *  Division and the state Home Department / Police (DGP); Yellow Zone
 *  permission comes from the airport's Air Traffic Control. "operator" marks a
 *  private airport company, not ATC. To update, edit the lists below. */

export type PermissionZone = "red" | "yellow";

export interface PermissionContact {
  /** "DGP", "Home", "Surat", "Dabolim Navy ATC"… */
  place: string;
  email: string;
  note?: string;
}

export interface PermissionRegion {
  name: string;
  kind: "state" | "ut";
  /** Other names people search by: cities, short forms. */
  aliases?: string[];
  red: PermissionContact[];
  yellow: PermissionContact[];
}

export interface CentralContact {
  office: string;
  role: string;
  emails: PermissionContact[];
}

export const PERMISSION_EMAILS_CHECKED = "8 December 2026";

/** Every Red Zone application goes here, whatever the state. */
export const MOCA_RED_ZONE: PermissionContact = {
  place: "MoCA SDIT Division",
  email: "sdit.div-moca@gov.in",
  note: "Red Zone applications, every state",
};

const OPERATOR = "Private airport company (operator), not ATC";
const ADANI = "Adani-run airport (operator)";
const IAF = "IAF airfield ATC";

export const CENTRAL_CONTACTS: CentralContact[] = [
  {
    office: "Ministry of Civil Aviation (MoCA)",
    role: "Red Zone applications (SDIT Division)",
    emails: [
      { place: "SDIT Division", email: "sdit.div-moca@gov.in" },
      { place: "Under Secretary, SDIT", email: "us.sdit-moca@gov.in" },
    ],
  },
  {
    office: "Ministry of Home Affairs (MHA)",
    role: "Security clearance",
    emails: [{ place: "MHA", email: "usvs-mha@nic.in", note: "Not published online; confirm it once with MHA" }],
  },
  {
    office: "Ministry of Defence (MoD)",
    role: "Defence areas",
    emails: [
      { place: "Defence Secretary", email: "defsecy@nic.in", note: "Not a drone desk" },
      { place: "Defence Minister's office", email: "rmo@mod.nic.in", note: "Not a drone desk" },
    ],
  },
  {
    office: "DGCA (Drone Directorate)",
    role: "UIN, type certificate, Drone Rules",
    emails: [
      { place: "Director (Ops), Drone", email: "mthakur.dgca@gov.in" },
      { place: "Director (AE), Drone", email: "thulasiraman.dgca@nic.in" },
    ],
  },
];

/** No verified email: AAI HQ / DigitalSky and the AAI Regional HQs. */
export const CENTRAL_MISSING = ["AAI HQ / DigitalSky (airspace, portal support)", "AAI Regional HQs (Regional Executive Directors)"];

export const PERMISSION_REGIONS: PermissionRegion[] = [
  /* ---------------- states ---------------- */
  {
    name: "Andhra Pradesh",
    kind: "state",
    aliases: ["AP", "Vizag"],
    red: [{ place: "DGP", email: "dgp@appolice.gov.in" }],
    yellow: [
      { place: "Visakhapatnam", email: "atcfpl-dega@navy.gov.in", note: "Navy airfield (INS Dega) ATC" },
      { place: "Vijayawada", email: "apd_vobz@aai.aero" },
      { place: "Tirupati", email: "apdtp@aai.aero" },
    ],
  },
  {
    name: "Arunachal Pradesh",
    kind: "state",
    red: [{ place: "DGP", email: "cc.polita-arn@nic.in" }],
    yellow: [
      { place: "Itanagar (Hollongi)", email: "apdholongi@aai.aero" },
      { place: "Tezu", email: "apdtezu@aai.aero" },
    ],
  },
  {
    name: "Assam",
    kind: "state",
    red: [{ place: "DGP", email: "dgp@assampolice.gov.in" }],
    yellow: [
      { place: "Guwahati", email: "cao.guwahatiairport@adani.com", note: ADANI },
      { place: "Dibrugarh", email: "apddib@aai.aero" },
      { place: "Silchar", email: "kutower-76@gov.in", note: IAF },
      { place: "Jorhat", email: "ats.1968@gov.in", note: IAF },
    ],
  },
  {
    name: "Bihar",
    kind: "state",
    red: [
      { place: "Home", email: "secy-home-bih@nic.in" },
      { place: "DGP", email: "dgp-bih@nic.in" },
    ],
    yellow: [
      { place: "Patna", email: "apdpatna@aai.aero" },
      { place: "Gaya", email: "apd_vegy@aai.aero" },
    ],
  },
  {
    name: "Chhattisgarh",
    kind: "state",
    red: [],
    yellow: [
      { place: "Raipur", email: "apdraipur@aai.aero" },
      { place: "Jagdalpur", email: "apdjagdalpur@gmail.com", note: "Gmail address, as listed in the eAIP" },
      { place: "Bilaspur", email: "apdbilaspur@gmail.com", note: "Gmail address, as listed in the eAIP" },
    ],
  },
  {
    name: "Goa",
    kind: "state",
    aliases: ["Panaji"],
    red: [
      { place: "Home", email: "ashome-sect.in@nic.in" },
      { place: "DGP", email: "dgpgoa@goapolice.gov.in" },
    ],
    yellow: [
      { place: "Mopa", email: "aocc.ggial@gmrgroup.in", note: "GMR-run airport (operator)" },
      { place: "Dabolim", email: "apdgoa@aai.aero" },
      { place: "Dabolim Navy ATC", email: "atc.hansa@navy.gov.in" },
    ],
  },
  {
    name: "Gujarat",
    kind: "state",
    aliases: ["Gandhinagar"],
    red: [
      { place: "Home", email: "sechome@gujarat.gov.in" },
      { place: "Home (ACS)", email: "pshome@gujarat.gov.in" },
      { place: "DGP", email: "dgp-gs@gujarat.gov.in" },
    ],
    yellow: [
      { place: "Ahmedabad", email: "cao.ahmedabadairport@adani.com", note: ADANI },
      { place: "Surat", email: "apdsurat@aai.aero" },
      { place: "Vadodara", email: "apdvadodara@aai.aero" },
      { place: "Rajkot", email: "apdvahs@aai.aero", note: "New Hirasar airport" },
    ],
  },
  {
    name: "Haryana",
    kind: "state",
    aliases: ["Gurugram", "Gurgaon", "Faridabad"],
    red: [],
    yellow: [{ place: "Hisar", email: "apdhisar@aai.aero" }],
  },
  {
    name: "Himachal Pradesh",
    kind: "state",
    aliases: ["HP", "Dharamshala", "Manali"],
    red: [{ place: "Home", email: "homesecy-hp@nic.in" }],
    yellow: [
      { place: "Shimla", email: "apdshimla@aai.aero" },
      { place: "Shimla ATC", email: "atc_vism@aai.aero" },
      { place: "Kangra (Gaggal)", email: "apd_kangra@aai.aero" },
      { place: "Kullu (Bhuntar)", email: "apdbhuntar@aai.aero" },
    ],
  },
  {
    name: "Jharkhand",
    kind: "state",
    red: [
      { place: "Home", email: "sec-home-jhr@nic.in" },
      { place: "DGP", email: "dgp@jhpolice.gov.in" },
    ],
    yellow: [
      { place: "Ranchi", email: "apd_verc@aai.aero" },
      { place: "Deoghar", email: "apd.deoghar@aai.aero" },
    ],
  },
  {
    name: "Karnataka",
    kind: "state",
    aliases: ["Bangalore", "Mysuru", "Mysore"],
    red: [],
    yellow: [
      { place: "Bengaluru (BIAL)", email: "aoccmanager@bialairport.com", note: "BIAL (operator)" },
      { place: "Mangaluru", email: "cao.mangaluruairport@adani.com", note: ADANI },
      { place: "Hubballi", email: "apchubli@aai.aero" },
      { place: "Belagavi", email: "apdvabm@aai.aero" },
    ],
  },
  {
    name: "Kerala",
    kind: "state",
    aliases: ["Trivandrum", "Cochin", "Calicut"],
    red: [{ place: "DGP", email: "dgp.pol@kerala.gov.in" }],
    yellow: [
      { place: "Thiruvananthapuram", email: "cao.thiruvananthapuramairport@adani.com", note: ADANI },
      { place: "Kochi (CIAL)", email: "aocc@cial.aero" },
      { place: "Kozhikode", email: "apd_calicut@aai.aero" },
      { place: "Kannur", email: "coo@kannurairport.aero" },
    ],
  },
  {
    name: "Madhya Pradesh",
    kind: "state",
    aliases: ["MP"],
    red: [
      { place: "Home", email: "pshome@mp.gov.in" },
      { place: "DGP", email: "dgpmp@mppolice.gov.in" },
    ],
    yellow: [
      { place: "Bhopal", email: "apdbhopal@aai.aero" },
      { place: "Indore", email: "apdindore@aai.aero" },
      { place: "Jabalpur", email: "apd_vajb@aai.aero" },
      { place: "Gwalior", email: "eagle.eye189@gov.in", note: IAF },
    ],
  },
  {
    name: "Maharashtra",
    kind: "state",
    aliases: ["Bombay"],
    red: [
      { place: "Home", email: "acs.home@maharashtra.gov.in" },
      { place: "DGP", email: "dgpms.mumbai@mahapolice.gov.in" },
    ],
    yellow: [
      { place: "Mumbai (CSMIA)", email: "aocc.planning@adani.com", note: ADANI },
      { place: "Pune", email: "niyantran-2@gov.in", note: IAF },
      { place: "Nagpur", email: "sr.apd@mihanindia.org" },
      { place: "Nagpur ATC", email: "vanp.ats@aai.aero" },
      { place: "Nashik (HAL Ozar)", email: "apd.nashik@hal-india.co.in" },
      { place: "Nashik ATC", email: "atc.nsk@hal-india.com" },
    ],
  },
  {
    name: "Manipur",
    kind: "state",
    red: [{ place: "DGP", email: "dgp-mnp@nic.in" }],
    yellow: [{ place: "Imphal", email: "apdimphal@aai.aero" }],
  },
  {
    name: "Meghalaya",
    kind: "state",
    red: [],
    yellow: [{ place: "Shillong (Umroi)", email: "apdshillong@aai.aero" }],
  },
  {
    name: "Mizoram",
    kind: "state",
    red: [],
    yellow: [
      { place: "Lengpui (Aizawl)", email: "aviationmizoram@gmail.com", note: "State-run airport; Gmail as listed in the eAIP" },
    ],
  },
  {
    name: "Nagaland",
    kind: "state",
    aliases: ["Kohima"],
    red: [
      { place: "Home", email: "secyhome-ngl@nic.in" },
      { place: "DGP", email: "dgp.ngl@nic.in" },
    ],
    yellow: [
      { place: "Dimapur", email: "apd_dimapur@aai.aero" },
      { place: "Dimapur ATC", email: "atc_dimapur@aai.aero" },
    ],
  },
  {
    name: "Odisha",
    kind: "state",
    aliases: ["Orissa", "Puri", "Cuttack"],
    red: [{ place: "Home", email: "homesec.or@nic.in" }],
    yellow: [
      { place: "Bhubaneswar", email: "apdbbsr@aai.aero" },
      { place: "Jharsuguda", email: "apd_vejh@aai.aero" },
    ],
  },
  {
    name: "Punjab",
    kind: "state",
    aliases: ["Mohali", "Jalandhar"],
    red: [],
    yellow: [
      { place: "Amritsar", email: "apdasr@aai.aero" },
      { place: "Ludhiana", email: "apdludhiana@aai.aero" },
    ],
  },
  {
    name: "Rajasthan",
    kind: "state",
    red: [{ place: "Home", email: "acs-home@rajasthan.gov.in" }],
    yellow: [
      { place: "Jaipur", email: "cao.jaipurairport@adani.com", note: ADANI },
      { place: "Udaipur", email: "apdvaud@aai.aero" },
      { place: "Udaipur ATC", email: "vaud_atc@aai.aero" },
      { place: "Jodhpur", email: "jjoats@nic.in", note: IAF },
    ],
  },
  {
    name: "Sikkim",
    kind: "state",
    aliases: ["Gangtok"],
    red: [{ place: "DGP", email: "dgp@sikkimpolice.nic.in" }],
    yellow: [{ place: "Pakyong", email: "apdpakyong@aai.aero" }],
  },
  {
    name: "Tamil Nadu",
    kind: "state",
    aliases: ["TN", "Madras", "Trichy"],
    red: [
      { place: "Home", email: "homesec@tn.gov.in" },
      { place: "DGP", email: "dgp@tn.gov.in" },
    ],
    yellow: [
      { place: "Chennai", email: "apdchennai@aai.aero" },
      { place: "Coimbatore", email: "apdcoimbatore@aai.aero" },
      { place: "Madurai", email: "apdmadurai@aai.aero" },
      { place: "Tiruchirappalli", email: "apdtrichy@aai.aero" },
    ],
  },
  {
    name: "Telangana",
    kind: "state",
    red: [{ place: "DGP", email: "dgp@tspolice.gov.in" }],
    yellow: [
      { place: "Hyderabad (RGIA)", email: "gmatmhial@aai.aero", note: "AAI air traffic management" },
      { place: "RGIA ATS ops", email: "vohs.ops@aai.aero" },
      { place: "RGIA operator (GMR)", email: "ceo.ghial@gmrgroup.in", note: OPERATOR },
      { place: "Begumpet", email: "apdhyderabad@aai.aero" },
      { place: "Begumpet ATS", email: "vohy.ats@aai.aero" },
    ],
  },
  {
    name: "Tripura",
    kind: "state",
    red: [{ place: "DGP", email: "dgp@tripurapolice.nic.in" }],
    yellow: [{ place: "Agartala", email: "apdagartala@aai.aero" }],
  },
  {
    name: "Uttar Pradesh",
    kind: "state",
    aliases: ["UP", "Noida", "Agra", "Prayagraj", "Kanpur"],
    red: [{ place: "DGP", email: "dgpcontrol-up@nic.in" }],
    yellow: [
      { place: "Lucknow", email: "cao.lucknowairport@adani.com", note: ADANI },
      { place: "Varanasi", email: "apdvns@aai.aero" },
      { place: "Ayodhya", email: "apdayodhya@aai.aero" },
      { place: "Gorakhpur", email: "ats.17@nic.in", note: IAF },
    ],
  },
  {
    name: "Uttarakhand",
    kind: "state",
    aliases: ["Rishikesh", "Haridwar"],
    red: [{ place: "Home", email: "secy-home-ua@nic.in" }],
    yellow: [
      { place: "Dehradun (Jolly Grant)", email: "apd_vidn@aai.aero" },
      { place: "Pantnagar", email: "apd_vipt@aai.aero" },
    ],
  },
  {
    name: "West Bengal",
    kind: "state",
    aliases: ["WB", "Calcutta", "Siliguri"],
    red: [{ place: "Home", email: "sechome@wb.gov.in" }],
    yellow: [
      { place: "Kolkata", email: "apdkolkata@aai.aero" },
      { place: "Bagdogra", email: "safe.hand@gov.in", note: IAF },
      { place: "Durgapur", email: "apd.dgp@bengalaero.com" },
    ],
  },

  /* ---------------- union territories ---------------- */
  {
    name: "Andaman & Nicobar Islands",
    kind: "ut",
    aliases: ["Andaman and Nicobar"],
    red: [],
    yellow: [
      { place: "Port Blair", email: "apc_vopb@aai.aero" },
      { place: "Port Blair terminal manager", email: "tm_portblair@aai.aero" },
      { place: "Port Blair Navy ATC", email: "atc-utkroshportblair@navy.gov.in" },
    ],
  },
  {
    name: "Chandigarh",
    kind: "ut",
    red: [],
    yellow: [
      { place: "Chandigarh Intl", email: "airportmanager@chial.org", note: "CHIAL (operator)" },
      { place: "Chandigarh IAF ATC", email: "control12@nic.in" },
    ],
  },
  {
    name: "Dadra & Nagar Haveli and Daman & Diu",
    kind: "ut",
    aliases: ["Daman", "Diu", "Silvassa", "Dadra and Nagar Haveli"],
    red: [],
    yellow: [],
  },
  {
    name: "Delhi (NCT)",
    kind: "ut",
    aliases: ["New Delhi", "NCR"],
    red: [{ place: "Home", email: "pshome@nic.in" }],
    yellow: [
      { place: "IGI operator (DIAL)", email: "dial.aocc@gmrgroup.in", note: OPERATOR },
      { place: "Safdarjung", email: "apdsap@aai.aero" },
    ],
  },
  {
    name: "Jammu & Kashmir",
    kind: "ut",
    aliases: ["Jammu and Kashmir", "J&K", "Kashmir"],
    red: [],
    yellow: [
      { place: "Srinagar", email: "ssbedi@nic.in", note: "IAF airfield; looks like a personal officer address" },
      { place: "Jammu", email: "ats.viju@gov.in" },
    ],
  },
  {
    name: "Ladakh",
    kind: "ut",
    aliases: ["Leh"],
    red: [],
    yellow: [],
  },
  {
    name: "Lakshadweep",
    kind: "ut",
    red: [],
    yellow: [
      { place: "Agatti", email: "apd-agatti@aai.aero" },
      { place: "Agatti ATS", email: "voat.ats@aai.aero" },
    ],
  },
  {
    name: "Puducherry",
    kind: "ut",
    aliases: ["Pondicherry"],
    red: [{ place: "DGP", email: "dgp.pon@nic.in" }],
    yellow: [{ place: "Puducherry", email: "apd-vopc@aai.aero" }],
  },
];

const norm = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9@.]+/g, " ").trim();

/** Regions matching the search, best first: a state that starts with the
 *  text, then a city or airport in it, then any email that contains it. */
export function searchRegions(query: string): { region: PermissionRegion; matchedPlace: string | null }[] {
  const q = norm(query);
  if (!q) return PERMISSION_REGIONS.map((region) => ({ region, matchedPlace: null }));
  const scored: { region: PermissionRegion; matchedPlace: string | null; score: number }[] = [];
  for (const region of PERMISSION_REGIONS) {
    const name = norm(region.name);
    const aliases = (region.aliases ?? []).map(norm);
    const places = [...region.red, ...region.yellow];
    let score = 0;
    let matchedPlace: string | null = null;
    if (name.startsWith(q) || aliases.some((a) => a === q)) score = 4;
    else if (name.split(" ").some((w) => w.startsWith(q)) || aliases.some((a) => a.startsWith(q))) score = 3;
    else {
      const place = places.find((p) => norm(p.place).split(" ").some((w) => w.startsWith(q)) || norm(p.place).startsWith(q));
      if (place) {
        score = 2;
        matchedPlace = place.place;
      } else {
        const hit = places.find((p) => norm(p.email).includes(q) || norm(p.note ?? "").includes(q)) ;
        if (hit || name.includes(q)) {
          score = 1;
          matchedPlace = hit?.place ?? null;
        }
      }
    }
    if (score) scored.push({ region, matchedPlace, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.region.name.localeCompare(b.region.name));
}
