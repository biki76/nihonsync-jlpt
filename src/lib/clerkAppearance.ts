export const clerkAppearance = {
  layout: {
    logoImageUrl: "/logo.png",
    logoPlacement: "inside" as const,
  },
  variables: {
    colorPrimary: "#E04F33",
    colorDanger: "#DC2626",
    colorSuccess: "#15803D",
    colorWarning: "#B45309",
    colorBackground: "#FFFFFF",
    colorInputBackground: "#FAF9F7",
    colorText: "#18181B",
    colorTextSecondary: "#52525B",
    colorInputText: "#18181B",
    borderRadius: "0.75rem",
    fontFamily: "var(--font-ui), Plus Jakarta Sans, sans-serif",
  },
  elements: {
    card: "rounded-[16px] border border-[#E6E2DA] shadow-lg",
    logoBox: "h-12 justify-center",
    logoImage: "h-12 w-12 rounded-xl object-cover shadow-xs",
    headerTitle: "font-extrabold tracking-tight text-[#18181B]",
    headerSubtitle: "text-[#52525B]",
    formButtonPrimary:
      "bg-[#E04F33] hover:bg-[#C83E23] text-white font-bold shadow-xs transition",
    socialButtonsBlockButton:
      "border-[#E6E2DA] bg-white hover:bg-[#FAF9F7] text-[#18181B] font-semibold",
    formFieldInput:
      "border-[#E6E2DA] bg-[#FAF9F7] focus:border-[#E04F33] focus:ring-[#E04F33]/20",
    footerActionLink: "text-[#E04F33] hover:text-[#C83E23] font-semibold",
    userButtonAvatarBox: "ring-2 ring-[#E04F33]/25",
  },
};
