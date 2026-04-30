import Link from "next/link";
import Image from "next/image";
import { TopNav } from "@/components/layout/top-nav";
import { Footer } from "@/components/layout/footer";

export default function NotFound() {
  return (
    <div className="min-h-screen flex flex-col bg-surface-dim">
      <TopNav />
      
      <main className="flex-1 flex flex-col items-center justify-center p-6 text-center mt-12 mb-12">
        <div className="relative w-full max-w-md aspect-square mb-8 rounded-3xl overflow-hidden shadow-2xl">
          <Image
            src="/images/404-no-wind.png"
            alt="Cartoon character blowing into a limp kite on a dry beach"
            fill
            className="object-cover"
          />
        </div>
        
        <h1 className="text-4xl md:text-6xl font-headline font-black text-on-surface mb-4 tracking-tight">
          Zero knots here!
        </h1>
        
        <p className="text-lg md:text-xl text-on-surface-variant/80 max-w-lg mb-10 leading-relaxed">
          The wind completely died on this page. Either the coordinates are off, or you&apos;ve wandered too far upwind.
        </p>
        
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-full bg-primary text-on-primary px-8 py-4 text-base font-bold uppercase tracking-widest hover:bg-primary/90 transition-all hover:scale-105 active:scale-95 shadow-lg shadow-primary/20"
        >
          <span className="material-symbols-outlined text-xl">
            explore
          </span>
          Find Better Wind
        </Link>
      </main>

      <Footer />
    </div>
  );
}
