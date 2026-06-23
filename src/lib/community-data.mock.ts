import { SkillLevel, WaterCondition } from "@/types";

// Self-contained mock types. The real Trip/Review/PublicProfile types in
// @/types are the Supabase-backed source of truth; these only exist so the
// Riders tab (UserProfiles) keeps rendering against legacy fixtures until
// a future phase replaces it with real profile reads.
export interface CommunityUser {
  id: string;
  name: string;
  skillLevel: SkillLevel;
  homeBase: string;
  spotsVisited: string[];
  sessionsCount: number;
  memberSince: string;
  bio: string;
}

export interface SpotReview {
  id: string;
  spotId: string;
  userId: string;
  rating: number;
  windConditions: {
    avgWindKts: number;
    direction: string;
    gusty: boolean;
  };
  waterCondition: WaterCondition;
  visitDate: string;
  title: string;
  body: string;
  helpful: number;
  createdAt: string;
}

export type ActivityType = "review" | "check_in" | "trip_planned";

export interface ActivityFeedItem {
  id: string;
  type: ActivityType;
  userId: string;
  spotId: string;
  timestamp: string;
  reviewId?: string;
  message?: string;
}

export const MOCK_USERS: CommunityUser[] = [
  {
    id: "user-1",
    name: "Marco Rossi",
    skillLevel: "advanced",
    homeBase: "Rome, Italy",
    spotsVisited: ["valdevaqueros-tarifa", "dakhla-morocco", "le-morne-mauritius", "prasonisi-rhodes", "sotavento-fuerteventura"],
    sessionsCount: 312,
    memberSince: "2022-03-15",
    bio: "Big air addict chasing storms across the Med. If the wind is over 30kts, I'm there.",
  },
  {
    id: "user-2",
    name: "Lisa van den Berg",
    skillLevel: "intermediate",
    homeBase: "Amsterdam, NL",
    spotsVisited: ["los-lances-tarifa", "sotavento-fuerteventura", "dakhla-morocco", "el-gouna-egypt", "lefkada-greece"],
    sessionsCount: 89,
    memberSince: "2023-11-02",
    bio: "Freestyle progression junkie. Flat water is life. Always looking for travel buddies.",
  },
  {
    id: "user-3",
    name: "Jake Morrison",
    skillLevel: "beginner",
    homeBase: "London, UK",
    spotsVisited: ["los-lances-tarifa", "el-gouna-egypt", "boracay-philippines"],
    sessionsCount: 24,
    memberSince: "2025-01-10",
    bio: "Just got into kiting last year. Hooked after my first water start in Tarifa!",
  },
  {
    id: "user-4",
    name: "Sofia Almeida",
    skillLevel: "advanced",
    homeBase: "Florianopolis, Brazil",
    spotsVisited: ["jericoacoara-brazil", "cumbuco-brazil", "cabarete-dominican-republic", "blouberg-cape-town", "kite-beach-maui"],
    sessionsCount: 540,
    memberSince: "2021-06-20",
    bio: "Wave riding is my meditation. Instructor by day, session hunter by night.",
  },
  {
    id: "user-5",
    name: "Tom Eriksen",
    skillLevel: "intermediate",
    homeBase: "Copenhagen, DK",
    spotsVisited: ["flag-beach-fuerteventura", "essaouira-morocco", "paje-zanzibar", "dahab-egypt"],
    sessionsCount: 156,
    memberSince: "2023-04-18",
    bio: "Wind nerd who tracks every session. Data-driven kite travel planning.",
  },
  {
    id: "user-6",
    name: "Aisha Patel",
    skillLevel: "intermediate",
    homeBase: "Dubai, UAE",
    spotsVisited: ["el-gouna-egypt", "dahab-egypt", "mui-ne-vietnam", "paje-zanzibar", "langebaan-south-africa"],
    sessionsCount: 102,
    memberSince: "2024-02-14",
    bio: "Escaped the office for a kite life. Currently on a 6-month trip around Africa.",
  },
  {
    id: "user-7",
    name: "Carlos Mendez",
    skillLevel: "advanced",
    homeBase: "Tulum, Mexico",
    spotsVisited: ["tulum-mexico", "cozumel-mexico", "cabarete-dominican-republic", "los-roques-venezuela", "hood-river-usa"],
    sessionsCount: 420,
    memberSince: "2020-09-01",
    bio: "Local instructor in Tulum. DM me if you need tips on Caribbean spots.",
  },
  {
    id: "user-8",
    name: "Mia Johansson",
    skillLevel: "beginner",
    homeBase: "Stockholm, SE",
    spotsVisited: ["lefkada-greece", "los-lances-tarifa"],
    sessionsCount: 12,
    memberSince: "2025-11-20",
    bio: "Complete beginner but already planning my next 3 trips. This sport is addictive.",
  },
];

export const MOCK_REVIEWS: SpotReview[] = [
  {
    id: "review-1",
    spotId: "valdevaqueros-tarifa",
    userId: "user-1",
    rating: 5,
    windConditions: { avgWindKts: 28, direction: "E", gusty: false },
    waterCondition: "wave",
    visitDate: "2026-02-10",
    title: "Levante was pumping!",
    body: "Scored 3 days of solid 25-30kts Levante. Waves were head-high and perfectly lined up. The vibe on the beach is unreal — everyone's stoked. Grabbed tapas in the old town after sunset sessions. Tarifa never disappoints.",
    helpful: 14,
    createdAt: "2026-02-15T10:30:00Z",
  },
  {
    id: "review-2",
    spotId: "dakhla-morocco",
    userId: "user-2",
    rating: 5,
    windConditions: { avgWindKts: 22, direction: "NE", gusty: false },
    waterCondition: "flat",
    visitDate: "2026-01-05",
    title: "Flat water paradise — best freestyle spot ever",
    body: "The lagoon is insane. Waist-deep water for miles, butter flat, and wind every single day. Stayed at a kite camp right on the lagoon. Progressed more in 10 days than 6 months at home. Only downside is the remote location but honestly that's part of the charm.",
    helpful: 23,
    createdAt: "2026-01-18T14:20:00Z",
  },
  {
    id: "review-3",
    spotId: "el-gouna-egypt",
    userId: "user-3",
    rating: 4,
    windConditions: { avgWindKts: 18, direction: "N", gusty: false },
    waterCondition: "flat",
    visitDate: "2025-09-15",
    title: "Perfect for learning",
    body: "As a beginner, El Gouna was exactly what I needed. Flat water, warm temps, and the kite schools are really professional. Wind was consistent 15-20kts every afternoon. The only thing is it can get crowded in the main lagoon area. Book early.",
    helpful: 8,
    createdAt: "2025-09-28T09:15:00Z",
  },
  {
    id: "review-4",
    spotId: "blouberg-cape-town",
    userId: "user-4",
    rating: 5,
    windConditions: { avgWindKts: 32, direction: "SE", gusty: true },
    waterCondition: "wave",
    visitDate: "2026-01-20",
    title: "Table Mountain sessions are unmatched",
    body: "Kiting with Table Mountain in the background is a bucket-list experience. The SE was firing at 30+ kts for a whole week. Waves were solid and the downwinder from Big Bay to Blouberg is world class. Just be prepared — this is NOT a beginner spot when it's on.",
    helpful: 19,
    createdAt: "2026-02-01T16:45:00Z",
  },
  {
    id: "review-5",
    spotId: "sotavento-fuerteventura",
    userId: "user-2",
    rating: 4,
    windConditions: { avgWindKts: 20, direction: "NE", gusty: false },
    waterCondition: "flat",
    visitDate: "2025-07-10",
    title: "The lagoon lives up to the hype",
    body: "Scored the lagoon at low tide — flat as a mirror. The wind was super consistent all week. Great for freestyle practice. Only giving 4 stars because at high tide the lagoon disappears and the spot gets choppy.",
    helpful: 11,
    createdAt: "2025-07-22T11:00:00Z",
  },
  {
    id: "review-6",
    spotId: "cabarete-dominican-republic",
    userId: "user-7",
    rating: 4,
    windConditions: { avgWindKts: 20, direction: "E", gusty: true },
    waterCondition: "chop",
    visitDate: "2025-08-05",
    title: "Great vibe, decent wind",
    body: "Cabarete has an awesome kite community. The thermals kick in around noon and you get solid 18-22kts until sunset. Water is warm, beers are cheap, and there's always a crew to ride with. Can get gusty near the reef though.",
    helpful: 7,
    createdAt: "2025-08-18T13:30:00Z",
  },
  {
    id: "review-7",
    spotId: "jericoacoara-brazil",
    userId: "user-4",
    rating: 5,
    windConditions: { avgWindKts: 25, direction: "SE", gusty: false },
    waterCondition: "flat",
    visitDate: "2025-10-01",
    title: "Jeri is magic",
    body: "The downwinders through the lagoons are like nothing else on Earth. Wind every day, crystal clear freshwater lagoons, and the sunset from the dune is spiritual. This place changed my life. Go before everyone finds out about it.",
    helpful: 31,
    createdAt: "2025-10-15T18:00:00Z",
  },
  {
    id: "review-8",
    spotId: "paje-zanzibar",
    userId: "user-5",
    rating: 4,
    windConditions: { avgWindKts: 18, direction: "SE", gusty: false },
    waterCondition: "flat",
    visitDate: "2026-01-10",
    title: "Turquoise water + steady wind",
    body: "Paje delivered exactly what I expected. The reef creates a massive flat water area at low tide. Wind was 15-20kts every day of my 2-week trip. The local food is incredible and accommodation is cheap. Just watch the tides — at high tide the spot changes completely.",
    helpful: 9,
    createdAt: "2026-01-28T10:45:00Z",
  },
  {
    id: "review-9",
    spotId: "le-morne-mauritius",
    userId: "user-1",
    rating: 5,
    windConditions: { avgWindKts: 24, direction: "SE", gusty: false },
    waterCondition: "wave",
    visitDate: "2025-08-20",
    title: "One Eye is the real deal",
    body: "Finally got to ride One Eye — the left-hand wave break outside the reef. It's technical and powerful but absolutely incredible. Inside the lagoon is flat and perfect for warming up. Le Morne is the total package for an advanced kiter.",
    helpful: 17,
    createdAt: "2025-09-05T08:30:00Z",
  },
  {
    id: "review-10",
    spotId: "kanaha-maui",
    userId: "user-4",
    rating: 5,
    windConditions: { avgWindKts: 22, direction: "NE", gusty: false },
    waterCondition: "wave",
    visitDate: "2025-06-15",
    title: "Trade winds + warm water = perfection",
    body: "Maui's trade winds are incredibly consistent. Kanaha had 20+ kts every single day for 2 weeks straight. The wave riding is technical but so rewarding. Turtles swimming under you while you kite — doesn't get better than that.",
    helpful: 22,
    createdAt: "2025-07-01T15:00:00Z",
  },
  {
    id: "review-11",
    spotId: "dahab-egypt",
    userId: "user-6",
    rating: 4,
    windConditions: { avgWindKts: 20, direction: "N", gusty: true },
    waterCondition: "chop",
    visitDate: "2025-06-20",
    title: "Desert winds and Red Sea vibes",
    body: "Dahab has a unique atmosphere — the mountains funneling wind through the gulf creates these powerful thermals. The Blue Hole is right there for rest days. Wind can be gusty so bring a bigger kite backup. Amazing value for money.",
    helpful: 6,
    createdAt: "2025-07-05T12:00:00Z",
  },
  {
    id: "review-12",
    spotId: "los-lances-tarifa",
    userId: "user-8",
    rating: 5,
    windConditions: { avgWindKts: 16, direction: "W", gusty: false },
    waterCondition: "flat",
    visitDate: "2026-03-01",
    title: "Perfect first kite trip!",
    body: "Los Lances is SO good for beginners. The Poniente wind is gentle and consistent, the water is shallow, and there's so much space. My instructor was amazing and I was riding upwind by day 3. Already planning my return trip!",
    helpful: 5,
    createdAt: "2026-03-10T09:00:00Z",
  },
  {
    id: "review-13",
    spotId: "essaouira-morocco",
    userId: "user-5",
    rating: 3,
    windConditions: { avgWindKts: 30, direction: "N", gusty: true },
    waterCondition: "chop",
    visitDate: "2025-07-25",
    title: "Too windy for comfort",
    body: "Essaouira is known for strong wind and it delivered — maybe too much. 30+ kts every day with gusty conditions made it challenging even on my 7m. The medina is beautiful and the food is great, but I'd recommend this spot only for confident riders who like powered conditions.",
    helpful: 12,
    createdAt: "2025-08-08T14:30:00Z",
  },
  {
    id: "review-14",
    spotId: "kite-beach-sal",
    userId: "user-6",
    rating: 5,
    windConditions: { avgWindKts: 20, direction: "NE", gusty: false },
    waterCondition: "flat",
    visitDate: "2026-02-01",
    title: "Cape Verde is severely underrated",
    body: "Kite Beach in Sal is incredible. Consistent 18-22kts trade winds, flat water, warm temps, and a growing kite community. The island is small but has everything you need. Flights from Europe are surprisingly affordable. This is my new favorite spot.",
    helpful: 15,
    createdAt: "2026-02-18T11:15:00Z",
  },
  {
    id: "review-15",
    spotId: "hood-river-usa",
    userId: "user-7",
    rating: 4,
    windConditions: { avgWindKts: 24, direction: "W", gusty: true },
    waterCondition: "chop",
    visitDate: "2025-07-15",
    title: "Columbia Gorge wind machine",
    body: "The Gorge effect is real — venturi winds ripping through the canyon. Hood River has incredible scenery with Mt. Hood in the background. Water is cold so bring a good wetsuit. The local brew scene after sessions is top-tier.",
    helpful: 10,
    createdAt: "2025-07-30T17:00:00Z",
  },
];

export const MOCK_ACTIVITY: ActivityFeedItem[] = [
  { id: "act-1", type: "review", userId: "user-8", spotId: "los-lances-tarifa", timestamp: "2026-03-10T09:00:00Z", reviewId: "review-12" },
  { id: "act-2", type: "check_in", userId: "user-7", spotId: "tulum-mexico", timestamp: "2026-03-08T14:30:00Z", message: "Session #421 in the books. Tulum delivering today!" },
  { id: "act-3", type: "trip_planned", userId: "user-2", spotId: "paje-zanzibar", timestamp: "2026-03-07T08:15:00Z", message: "Planning a 3-week trip to Zanzibar in June. Who's in?" },
  { id: "act-4", type: "review", userId: "user-6", spotId: "kite-beach-sal", timestamp: "2026-02-18T11:15:00Z", reviewId: "review-14" },
  { id: "act-5", type: "check_in", userId: "user-1", spotId: "prasonisi-rhodes", timestamp: "2026-03-05T16:00:00Z", message: "Early season Meltemi showing up. Prasonisi is ON." },
  { id: "act-6", type: "trip_planned", userId: "user-5", spotId: "le-morne-mauritius", timestamp: "2026-03-04T10:00:00Z", message: "Booked flights to Mauritius for August. Let's go!" },
  { id: "act-7", type: "review", userId: "user-1", spotId: "valdevaqueros-tarifa", timestamp: "2026-02-15T10:30:00Z", reviewId: "review-1" },
  { id: "act-8", type: "check_in", userId: "user-4", spotId: "cumbuco-brazil", timestamp: "2026-03-02T12:45:00Z", message: "Cumbuco never lets you down. 22kts and sunshine." },
  { id: "act-9", type: "trip_planned", userId: "user-3", spotId: "dakhla-morocco", timestamp: "2026-03-01T09:30:00Z", message: "Finally booking Dakhla! Any camp recommendations?" },
  { id: "act-10", type: "review", userId: "user-8", spotId: "los-lances-tarifa", timestamp: "2026-03-10T09:00:00Z", reviewId: "review-12" },
  { id: "act-11", type: "check_in", userId: "user-6", spotId: "langebaan-south-africa", timestamp: "2026-02-28T15:20:00Z", message: "Langebaan lagoon session. Flat water therapy." },
  { id: "act-12", type: "trip_planned", userId: "user-1", spotId: "kanaha-maui", timestamp: "2026-02-25T07:00:00Z", message: "Hawaii trip planned for May. Who knows Maui?" },
  { id: "act-13", type: "review", userId: "user-2", spotId: "dakhla-morocco", timestamp: "2026-01-18T14:20:00Z", reviewId: "review-2" },
  { id: "act-14", type: "check_in", userId: "user-5", spotId: "flag-beach-fuerteventura", timestamp: "2026-02-22T11:30:00Z", message: "Flag Beach delivering solid NE trades." },
  { id: "act-15", type: "review", userId: "user-4", spotId: "blouberg-cape-town", timestamp: "2026-02-01T16:45:00Z", reviewId: "review-4" },
  { id: "act-16", type: "trip_planned", userId: "user-8", spotId: "el-gouna-egypt", timestamp: "2026-02-20T13:00:00Z", message: "Thinking about El Gouna for my next lesson trip. Looks perfect!" },
  { id: "act-17", type: "check_in", userId: "user-7", spotId: "cozumel-mexico", timestamp: "2026-02-18T10:00:00Z", message: "Quick session in Cozumel between work calls." },
  { id: "act-18", type: "review", userId: "user-5", spotId: "paje-zanzibar", timestamp: "2026-01-28T10:45:00Z", reviewId: "review-8" },
  { id: "act-19", type: "trip_planned", userId: "user-4", spotId: "ponta-preta-sal", timestamp: "2026-02-15T08:30:00Z", message: "Ponta Preta wave mission in March. Need experienced riders!" },
  { id: "act-20", type: "check_in", userId: "user-3", spotId: "boracay-philippines", timestamp: "2026-02-12T14:15:00Z", message: "Boracay sunset session. Still can't believe this is real." },
];

export function getUserById(id: string): CommunityUser | undefined {
  return MOCK_USERS.find((u) => u.id === id);
}

export function getReviewsForSpot(spotId: string): SpotReview[] {
  return MOCK_REVIEWS.filter((r) => r.spotId === spotId);
}

export function getReviewsByUser(userId: string): SpotReview[] {
  return MOCK_REVIEWS.filter((r) => r.userId === userId);
}

export function getReviewById(id: string): SpotReview | undefined {
  return MOCK_REVIEWS.find((r) => r.id === id);
}

export function getActivityFeed(): ActivityFeedItem[] {
  return [...MOCK_ACTIVITY].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
  );
}
