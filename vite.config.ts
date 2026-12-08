import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// base "./" : l'appli marche quel que soit le chemin GitHub Pages (/NeuroSpace/ ou /neurospace/)
export default defineConfig({
  base: "./",
  plugins: [
    VitePWA({
      registerType: "autoUpdate",
      // Service worker écrit à la main (src/sw.ts) pour recevoir les images partagées depuis les autres applis.
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      injectManifest: { globPatterns: ["**/*.{js,css,html,svg,png,webmanifest}"] },
      includeAssets: ["icon.svg"],
      manifest: {
        name: "NeuroSpace",
        short_name: "NeuroSpace",
        description: "Mon deuxième cerveau",
        lang: "fr",
        start_url: "./",
        scope: "./",
        display: "standalone",
        background_color: "#07080a",
        theme_color: "#07080a",
        // « Partager → NeuroSpace » depuis les autres applis
        share_target: {
          action: "./partage", method: "POST", enctype: "multipart/form-data",
          params: { title: "titre", text: "texte", url: "lien", files: [{ name: "images", accept: ["image/*"] }] },
        },
        // Appui long sur l'icône
        shortcuts: [
          { name: "Nouvelle info", short_name: "Nouvelle", url: "./?action=nouvelle", icons: [{ src: "icon-192.png", sizes: "192x192" }] },
          { name: "Dicter une info", short_name: "Dicter", url: "./?action=dicter", icons: [{ src: "icon-192.png", sizes: "192x192" }] },
          { name: "Rechercher", short_name: "Rechercher", url: "./?action=chercher", icons: [{ src: "icon-192.png", sizes: "192x192" }] },
          { name: "Console", short_name: "Console", url: "./?action=console", icons: [{ src: "icon-192.png", sizes: "192x192" }] },
          { name: "Réviser", short_name: "Réviser", url: "./?action=revision", icons: [{ src: "icon-192.png", sizes: "192x192" }] },
        ],
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
        ]
      }
    })
  ]
});
