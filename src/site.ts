export type SiteConfig = {
  name: string;
  title: string;
  description: string;
  role: string;
  bio: {
    greeting: string;
    paragraphs: string[];
  };
  nav: {
    title: string;
    href: string;
  }[];
  socials: {
    title: string;
    href: string;
    username: string;
  }[];
  footer: {
    credit: string;
  };
};

export const siteConfig: SiteConfig = {
  name: "Baiq",
  title: "Baiq - Student, Developer",
  description: "Full-stack developer from Indonesia.",
  role: "Student • Developer",
  bio: {
    greeting: "Hello ~",
    paragraphs: [
      "I'm a 22-year-old developer from Indonesia building full-stack web apps and clean interfaces. Most of my learning happens by shipping side projects and trying out new tools.",
      "Outside of code, I spend a lot of time lifting at the gym and training for strength. Regular training keeps my routine steady both at and away from the desk.",
      "When I'm taking a break, I usually listen to phonk, rap, and melancholic tracks. I also build mobile experiments with React Native and play competitive matches in Marvel Rivals and CS2.",
    ],
  },
  nav: [
    {
      title: "Home",
      href: "/",
    },
    {
      title: "Logs",
      href: "/logs",
    },
    {
      title: "Guestbook",
      href: "/guestbook",
    },
    {
      title: "Projects",
      href: "/projects",
    },
    {
      title: "Posts",
      href: "/posts",
    },
  ],
  socials: [
    {
      title: "GitHub",
      href: "https://github.com/puruhitaaa",
      username: "@puruhitaaa",
    },
    {
      title: "Instagram",
      href: "https://instagram.com/baiqueee",
      username: "@baiqueee",
    },
    {
      title: "LinkedIn",
      href: "https://linkedin.com/in/pahuger-baiq",
      username: "@pahuger-baiq",
    },
    {
      title: "Email",
      href: "mailto:hughdev101@gmail.com",
      username: "hughdev101@gmail.com",
    },
    {
      title: "Discord",
      href: "https://discord.com/users/whatthedogdoin_",
      username: "@whatthedogdoin_",
    },
  ],
  footer: {
    credit: "Built by Baiq",
  },
} as const;
