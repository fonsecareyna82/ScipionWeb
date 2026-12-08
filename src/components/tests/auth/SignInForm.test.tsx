import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, beforeEach, vi } from "vitest";
import SignInForm from "@/components/auth/SignInForm";
import { listSignInProviders, login, passwordResetAvailable } from "@/api/auth";

const mockNavigate = vi.fn();

vi.mock("@/api/auth", () => ({
  login: vi.fn(),
  rememberSignInChoice: vi.fn(),
  passwordResetAvailable: vi.fn().mockResolvedValue(true),
  listSignInProviders: vi.fn().mockResolvedValue([]),
  signInWithProviderUrl: (key: string) => `/api/auth/oidc/${key}/start?returnTo=x`,
}));

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
    Link: ({ to, children, ...props }: any) => (
      <a href={to} {...props}>
        {children}
      </a>
    ),
  };
});

vi.mock("@/icons", () => ({
  EyeIcon: (props: any) => <svg data-testid="eye-open-icon" {...props} />,
  EyeCloseIcon: (props: any) => <svg data-testid="eye-close-icon" {...props} />,
}));

vi.mock("@/components/form/Label", () => ({
  default: ({ children }: { children: React.ReactNode }) => <label>{children}</label>,
}));

vi.mock("@/components/form/input/InputField", () => ({
  default: ({ value, onChange, ...props }: any) => (
    <input value={value} onChange={onChange} {...props} />
  ),
}));

vi.mock("@/components/form/input/Checkbox", () => ({
  default: ({ checked, onChange, label }: any) => (
    <label>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  ),
}));

vi.mock("@/components/ui/button/Button", () => ({
  default: ({ children, ...props }: any) => <button {...props}>{children}</button>,
}));

function renderComponent() {
  return render(
    <MemoryRouter>
      <SignInForm />
    </MemoryRouter>,
  );
}

describe("SignInForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("offers no password reset while ScipionWeb sends no mail", async () => {
    vi.mocked(passwordResetAvailable).mockResolvedValueOnce(false);
    renderComponent();

    await waitFor(() => expect(passwordResetAvailable).toHaveBeenCalled());
    expect(screen.queryByRole("link", { name: "Forgot password?" })).not.toBeInTheDocument();
  });

  it("renders the form fields and links", async () => {
    renderComponent();
    expect(await screen.findByRole("link", { name: "Forgot password?" })).toBeInTheDocument();

    expect(screen.getByText("Sign In")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("info@gmail.com")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Enter your password")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Forgot password?" })).toHaveAttribute("href", "/forgot-password");
    expect(screen.getByRole("link", { name: "Sign Up" })).toHaveAttribute("href", "/signup");
  });

  it("toggles password visibility", () => {
    renderComponent();

    const passwordInput = screen.getByPlaceholderText("Enter your password") as HTMLInputElement;
    expect(passwordInput.type).toBe("password");

    fireEvent.click(screen.getByTestId("eye-close-icon").parentElement!);
    expect(passwordInput.type).toBe("text");

    fireEvent.click(screen.getByTestId("eye-open-icon").parentElement!);
    expect(passwordInput.type).toBe("password");
  });

  it("submits credentials and navigates on successful login", async () => {
    vi.mocked(login).mockResolvedValue(undefined as any);

    renderComponent();

    fireEvent.change(screen.getByPlaceholderText("info@gmail.com"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("Enter your password"), {
      target: { value: "secret123" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(login).toHaveBeenCalledWith("user@example.com", "secret123", false);
    });

    expect(mockNavigate).toHaveBeenCalledWith("/home");
  });

  it("keeps the session when 'Keep me logged in' is ticked, by its text too", async () => {
    vi.mocked(login).mockResolvedValue(undefined as any);
    renderComponent();

    fireEvent.click(screen.getByText("Keep me logged in"));
    expect(screen.getByRole("checkbox", { name: "Keep me logged in" })).toBeChecked();
    fireEvent.change(screen.getByPlaceholderText("info@gmail.com"), { target: { value: "user@example.com" } });
    fireEvent.change(screen.getByPlaceholderText("Enter your password"), { target: { value: "secret123" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => expect(login).toHaveBeenCalledWith("user@example.com", "secret123", true));
  });

  it("shows a friendly message for invalid credentials", async () => {
    vi.mocked(login).mockRejectedValue(new Error("Invalid credentials"));

    renderComponent();

    fireEvent.change(screen.getByPlaceholderText("info@gmail.com"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("Enter your password"), {
      target: { value: "wrong-password" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(
      await screen.findByText("Invalid credentials. Check your email and password."),
    ).toBeInTheDocument();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it("shows a friendly message when email is not verified", async () => {
    vi.mocked(login).mockRejectedValue(new Error("Email not verified"));

    renderComponent();

    fireEvent.change(screen.getByPlaceholderText("info@gmail.com"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("Enter your password"), {
      target: { value: "secret123" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(
      await screen.findByText("You must verify your email before logging in."),
    ).toBeInTheDocument();
  });

  it("shows the original error message for other Error instances", async () => {
    vi.mocked(login).mockRejectedValue(new Error("Backend temporarily unavailable"));

    renderComponent();

    fireEvent.change(screen.getByPlaceholderText("info@gmail.com"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("Enter your password"), {
      target: { value: "secret123" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(
      await screen.findByText("Backend temporarily unavailable"),
    ).toBeInTheDocument();
  });

  it("shows a generic message for non-Error rejections", async () => {
    vi.mocked(login).mockRejectedValue("random failure");

    renderComponent();

    fireEvent.change(screen.getByPlaceholderText("info@gmail.com"), {
      target: { value: "user@example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("Enter your password"), {
      target: { value: "secret123" },
    });

    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));

    expect(
      await screen.findByText("Unexpected error during login"),
    ).toBeInTheDocument();
  });

  it("shows the notice it was sent with and fills in the email, as after signing up", () => {
    render(
      <MemoryRouter initialEntries={[{
        pathname: "/signin",
        state: { notice: "An administrator has to activate it.", email: "new@example.com" },
      }]}>
        <SignInForm />
      </MemoryRouter>,
    );

    expect(screen.getByRole("status")).toHaveTextContent("An administrator has to activate it.");
    expect(screen.getByDisplayValue("new@example.com")).toBeInTheDocument();
  });

  it("offers a button per institution an administrator set up, and none by default", async () => {
    vi.mocked(listSignInProviders).mockResolvedValueOnce([{ key: "esrf", label: "ESRF" }]);
    const { unmount } = render(<MemoryRouter><SignInForm /></MemoryRouter>);
    const button = await screen.findByRole("link", { name: "Sign in with ESRF" });
    expect(button).toHaveAttribute("href", "/api/auth/oidc/esrf/start?returnTo=x");
    unmount();

    render(<MemoryRouter><SignInForm /></MemoryRouter>);
    await waitFor(() => expect(listSignInProviders).toHaveBeenCalledTimes(2));
    expect(screen.queryByTestId("sign-in-providers")).not.toBeInTheDocument();
  });
});
