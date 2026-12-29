import type { CSSProperties } from "react";
import { Body, Button, Container, Head, Heading, Hr, Html, Link, Section, Text } from "@react-email/components";

interface PasswordResetEmailProps {
  link: string;
}

export const PasswordResetEmail = ({ link }: PasswordResetEmailProps) => (
  <Html lang="ko">
    <Head />
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>비밀번호 재설정</Heading>
        <Text style={text}>아래 버튼을 눌러 새 비밀번호를 정해 주세요. 이 링크는 30분 동안 한 번만 쓸 수 있습니다.</Text>
        <Section style={center}>
          <Button href={link} style={button}>새 비밀번호 정하기</Button>
        </Section>
        <Text style={text}>본인이 요청하지 않았다면 이 메일을 무시해 주세요. 비밀번호는 바뀌지 않습니다.</Text>
        <Hr style={line} />
        <Section lang="en">
          <Heading style={h1}>Reset your password</Heading>
          <Text style={text}>Choose a new password with the button below. The link works once, for 30 minutes.</Text>
          <Section style={center}>
            <Button href={link} style={button}>Choose a new password</Button>
          </Section>
          <Text style={text}>If you did not ask for this, ignore this email. Your password stays the same.</Text>
        </Section>
        <Hr style={line} />
        <Text style={small}>
          버튼이 열리지 않으면 이 주소를 여세요. / If the button does not work, open this address.
          <br />
          <Link href={link} style={address}>{link}</Link>
        </Text>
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
const text: CSSProperties = { color: "#555", fontSize: "16px", lineHeight: "26px", margin: "0" };
const center: CSSProperties = { margin: "24px 0", textAlign: "center" };
const button: CSSProperties = { backgroundColor: "#000", borderRadius: "8px", color: "#fff", fontSize: "16px", fontWeight: 700, padding: "14px 24px" };
const line: CSSProperties = { borderColor: "#e4e4e7", margin: "32px 0" };
const small: CSSProperties = { color: "#6b7280", fontSize: "13px", lineHeight: "20px", margin: "0" };
const address: CSSProperties = { color: "#6b7280", wordBreak: "break-all" };

export default PasswordResetEmail;
