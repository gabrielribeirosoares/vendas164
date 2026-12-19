import forge from "node-forge";
import { NFE_NAMESPACE } from "./xmlBuilder.ts";
import { extractAndCanonicalizeElement, extractElementXml } from "./xmlC14n.ts";
import type { ParsedA1Certificate } from "./certificateA1.ts";

const XMLDSIG_NS = "http://www.w3.org/2000/09/xmldsig#";
const C14N_ALGO = "http://www.w3.org/TR/2001/REC-xml-c14n-20010315";
const RSA_SHA1_ALGO = "http://www.w3.org/2000/09/xmldsig#rsa-sha1";
const SHA1_ALGO = "http://www.w3.org/2000/09/xmldsig#sha1";
const ENVELOPED_ALGO = "http://www.w3.org/2000/09/xmldsig#enveloped-signature";

export type SignableNFeTag = "infNFe" | "infEvento" | "infInut";

const ROOT_TAG_BY_TARGET: Record<SignableNFeTag, string> = {
  infNFe: "NFe",
  infEvento: "evento",
  infInut: "inutNFe",
};

export function signNFeXml(
  xml: string,
  cert: ParsedA1Certificate,
  tagToSign: SignableNFeTag = "infNFe",
): string {
  const { canonical: canonicalTarget, id } = extractAndCanonicalizeElement(xml, tagToSign, NFE_NAMESPACE);
  if (!id) {
    throw new Error(`Atributo Id não encontrado no elemento <${tagToSign}>.`);
  }

  const digestMd = forge.md.sha1.create();
  digestMd.update(canonicalTarget, "utf8");
  const digestValue = forge.util.encode64(digestMd.digest().getBytes());

  const signedInfo =
    `<SignedInfo xmlns="${XMLDSIG_NS}">` +
    `<CanonicalizationMethod Algorithm="${C14N_ALGO}"></CanonicalizationMethod>` +
    `<SignatureMethod Algorithm="${RSA_SHA1_ALGO}"></SignatureMethod>` +
    `<Reference URI="#${id}">` +
    `<Transforms>` +
    `<Transform Algorithm="${ENVELOPED_ALGO}"></Transform>` +
    `<Transform Algorithm="${C14N_ALGO}"></Transform>` +
    `</Transforms>` +
    `<DigestMethod Algorithm="${SHA1_ALGO}"></DigestMethod>` +
    `<DigestValue>${digestValue}</DigestValue>` +
    `</Reference>` +
    `</SignedInfo>`;

  const privateKey = forge.pki.privateKeyFromPem(cert.privateKeyPem) as forge.pki.rsa.PrivateKey;
  const sigMd = forge.md.sha1.create();
  sigMd.update(signedInfo, "utf8");
  const signatureBytes = privateKey.sign(sigMd);
  const signatureValue = forge.util.encode64(signatureBytes);

  const signatureXml =
    `<Signature xmlns="${XMLDSIG_NS}">` +
    signedInfo.replace(`<SignedInfo xmlns="${XMLDSIG_NS}">`, "<SignedInfo>") +
    `<SignatureValue>${signatureValue}</SignatureValue>` +
    `<KeyInfo><X509Data><X509Certificate>${cert.certDerBase64}</X509Certificate></X509Data></KeyInfo>` +
    `</Signature>`;

  const rootTag = ROOT_TAG_BY_TARGET[tagToSign];
  const closingTag = `</${rootTag}>`;
  const closeIdx = xml.lastIndexOf(closingTag);
  if (closeIdx === -1) {
    throw new Error(`Tag raiz ${closingTag} não encontrada para inserir <Signature>.`);
  }

  return `${xml.slice(0, closeIdx)}${signatureXml}${xml.slice(closeIdx)}`;
}

export function verifyXmlSignature(
  signedXml: string,
  tagSigned: SignableNFeTag = "infNFe",
): { valid: boolean; reason?: string } {
  try {
    const signatureFragment = extractElementXml(signedXml, "Signature");
    const digestMatch = signatureFragment.match(/<DigestValue>([^<]+)<\/DigestValue>/);
    const sigMatch = signatureFragment.match(/<SignatureValue>([^<]+)<\/SignatureValue>/);
    const x509Match = signatureFragment.match(/<X509Certificate>([^<]+)<\/X509Certificate>/);

    if (!digestMatch || !sigMatch || !x509Match) {
      return { valid: false, reason: "Estrutura <Signature> incompleta (DigestValue, SignatureValue ou X509Certificate ausente)." };
    }

    const xmlWithoutSig = signedXml.replace(signatureFragment, "");
    const { canonical: canonicalTarget } = extractAndCanonicalizeElement(xmlWithoutSig, tagSigned, NFE_NAMESPACE);

    const expectedDigestMd = forge.md.sha1.create();
    expectedDigestMd.update(canonicalTarget, "utf8");
    const expectedDigest = forge.util.encode64(expectedDigestMd.digest().getBytes());
    const embeddedDigest = digestMatch[1].replace(/\s+/g, "");

    if (expectedDigest !== embeddedDigest) {
      return { valid: false, reason: "DigestValue não corresponde ao conteúdo do XML (documento alterado após assinatura)." };
    }

    const { canonical: canonicalSignedInfo } = extractAndCanonicalizeElement(signatureFragment, "SignedInfo", XMLDSIG_NS);
    const certDer = forge.util.decode64(x509Match[1].replace(/\s+/g, ""));
    const certAsn1 = forge.asn1.fromDer(certDer);
    const cert = forge.pki.certificateFromAsn1(certAsn1);
    const publicKey = cert.publicKey as forge.pki.rsa.PublicKey;

    const sigMd = forge.md.sha1.create();
    sigMd.update(canonicalSignedInfo, "utf8");
    const sigBytes = forge.util.decode64(sigMatch[1].replace(/\s+/g, ""));
    const verified = publicKey.verify(sigMd.digest().getBytes(), sigBytes);

    if (!verified) {
      return { valid: false, reason: "Assinatura criptográfica (SignatureValue) inválida." };
    }
    return { valid: true };
  } catch (err) {
    return {
      valid: false,
      reason: err instanceof Error ? err.message : "Erro ao verificar assinatura digital XML.",
    };
  }
}
