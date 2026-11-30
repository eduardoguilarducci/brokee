/** Demo recent customers for the Calls desk (SIP dial targets). */

export type RecentContact = {
  id: string;
  name: string;
  phone: string;
  company: string;
};

export const DEMO_RECENT_CONTACTS: RecentContact[] = [
  {
    id: "me-mobile",
    name: "My mobile (test)",
    phone: "+5511998959898",
    company: "Personal",
  },
  {
    id: "alice",
    name: "Alice Mendes",
    phone: "+5511987654321",
    company: "Acme Brokers",
  },
  {
    id: "bruno",
    name: "Bruno Costa",
    phone: "+5511912345678",
    company: "Horizon Seguros",
  },
  {
    id: "clara",
    name: "Clara Nguyen",
    phone: "+14155552671",
    company: "Pacific Mutual",
  },
  {
    id: "diego",
    name: "Diego Alvarez",
    phone: "+34612345678",
    company: "Iberia Cover",
  },
];
