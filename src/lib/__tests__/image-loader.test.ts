import { expect, test } from "bun:test";
import { canResize, cloudinaryLoader } from "../image-loader";

const cdn = "https://res.cloudinary.com/demo/image/upload/";

test("Cloudinary serves responsive covers and profile photos directly", () => {
  for (const path of ["v123/projects/cat.png", "v321/profile/photo.jpg"]) {
    expect(canResize(cdn + path)).toBe(true);
    for (const width of [384, 750, 1440]) {
      expect(cloudinaryLoader({ src: cdn + path, width })).toBe(
        cdn + "f_auto,q_auto,w_" + width + ",c_limit/" + path,
      );
    }
  }
});

test("local, signed, animated, transformed and external images keep their source", () => {
  for (const src of [
    "/assets/images/home-pic.webp",
    "https://lh3.googleusercontent.com/avatar",
    "https://coverartarchive.org/release/album/front",
    cdn + "s--sig--/v123/projects/cat.png",
    cdn + "v123/projects/cat.png?token=demo",
    cdn + "v123/projects/animation.gif",
    cdn + "w_100/v123/projects/cat.png",
  ])
    expect(canResize(src)).toBe(false);
});
