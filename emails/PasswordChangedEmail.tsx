import type { CSSProperties } from "react";
import { Body, Container, Head, Heading, Hr, Html, Link, Section, Text } from "@react-email/components";

interface PasswordChangedEmailProps {
  recoveryLink: string;
}

export const PasswordChangedEmail = ({ recoveryLink }: PasswordChangedEmailProps) => (
  <Html lang="ko">
    <Head />
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>비밀번호가 바뀌었습니다</Heading>
        <Text style={text}>Potata 계정의 비밀번호가 새로 저장됐고, 모든 기기에서 로그아웃됐습니다. 새 비밀번호로 다시 로그인해 주세요.</Text>
        <Text style={text}>
          본인이 바꾸지 않았다면 <Link href={recoveryLink} style={link}>여기에서 계정을 되찾아 주세요</Link>.
        </Text>
        <Hr style={line} />
        <Section lang="en">
          <Heading style={h1}>Your password was changed</Heading>
          <Text style={text}>A new password was saved for your Potata account and you were signed out on every device. Sign in again with the new password.</Text>
          <Text style={text}>
            If this was not you, <Link href={recoveryLink} style={link}>get your account back here</Link>.
          </Text>
        </Section>
      </Container>
    </Body>
  </Html>
);

const main: CSSProperties = {
  backgroundColor: "#ffffff",
  fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Oxygen-Sans,Ubuntu,Cantarell,"Helvetica Neue",sans-serif',
};
const container: CSSProperties = { margin: "0 auto", padding: "40px 20px", maxWidth: "560px" };
const h1: CSSProperties = { color: "#333", fontSize: "24px", fontWeight: 600, margin: "24px 0", textAlign: "center" };
const text: CSSProperties = { color: "#555", fontSize: "16px", lineHeight: "26px", margin: "0 0 16px" };
const line: CSSProperties = { borderColor: "#e4e4e7", margin: "32px 0" };
const link: CSSProperties = { color: "#000", fontWeight: 700, textDecoration: "underline" };

export default PasswordChangedEmail;
