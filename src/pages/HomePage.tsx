import HomeNav from '@/components/home/HomeNav';
import HomeHero from '@/components/home/HomeHero';
import { About, HomeFooter, Insights } from '@/components/home/HomeSections';

export default function HomePage() {
  return (
    <div className="min-h-screen bg-white">
      <HomeNav />
      <main>
        <HomeHero />
        <Insights />
        <About />
      </main>
      <HomeFooter />
    </div>
  );
}
