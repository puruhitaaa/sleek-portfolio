import Footer from "@/components/shared/Footer";
import Header from "@/components/shared/Header";
import ChatWidget from "@/components/widgets/ChatWidget";

export default function Layout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background"
      >
        Skip to content
      </a>
      <div className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col px-4 pb-24 pt-8 sm:px-6 sm:pb-24 sm:pt-14 lg:max-w-3xl lg:pb-24 lg:pt-20">
        <Header />
        <main id="main-content" className="flex flex-1 flex-col py-6 sm:py-8">
          {children}
        </main>
        <Footer />
      </div>
      <ChatWidget />
    </div>
  );
}
