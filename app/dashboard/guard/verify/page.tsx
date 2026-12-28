import VerifyVisitor from "@/components/VerifyVisitor";

/** Hands the page the public key, so it is never stored next to the offline list. */
export default function VerifyVisitorPage() {
  return <VerifyVisitor publicKey={process.env.ACCESS_CODE_PUBLIC_KEY ?? ""} />;
}
