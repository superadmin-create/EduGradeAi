import BrandLogo from "@/components/brand-logo";

export default function StudentPortalHeading({ collegeName }: { collegeName: string }) {
  const repeatsLogo = /^leap\s*up(?:\s*\(main admin\))?$/i.test(collegeName.trim());

  return (
    <div className="mb-8 pt-8 text-center">
      <div className="mb-6 flex justify-center">
        <BrandLogo className="w-[144px]" />
      </div>
      {repeatsLogo ? (
        <h1 className="text-base font-medium text-muted-foreground">
          Student Assignment Submission Portal
        </h1>
      ) : (
        <>
          <h1 className="font-display text-3xl font-bold text-foreground" data-testid="text-college-name">
            {collegeName}
          </h1>
          <p className="mt-2 text-muted-foreground">Student Assignment Submission Portal</p>
        </>
      )}
    </div>
  );
}
