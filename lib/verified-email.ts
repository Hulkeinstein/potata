"use client";

let verifiedEmail = "";

export function setVerifiedEmail(email: string) {
  verifiedEmail = email;
}

export function takeVerifiedEmail(): string {
  const email = verifiedEmail;
  verifiedEmail = "";
  return email;
}
