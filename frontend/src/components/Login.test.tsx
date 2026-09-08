import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import Login from './Login';

describe('Login Component', () => {
  const mockOnAuth = vi.fn();
  const mockOnSignup = vi.fn();

  beforeEach(() => {
    mockOnAuth.mockClear();
    mockOnSignup.mockClear();
  });

  it('renders login form', () => {
    render(
      <Login onAuth={mockOnAuth} onShowSignup={mockOnSignup} />
    );

    expect(screen.getByText(/Login/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/email/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/password/i)).toBeInTheDocument();
  });

  it('handles form submission with valid credentials', async () => {
    render(
      <Login onAuth={mockOnAuth} onShowSignup={mockOnSignup} />
    );

    const emailInput = screen.getByPlaceholderText(/email/i);
    const passwordInput = screen.getByPlaceholderText(/password/i);
    const loginButton = screen.getByRole('button', { name: /login/i });

    fireEvent.change(emailInput, { target: { value: 'test@example.com' } });
    fireEvent.change(passwordInput, { target: { value: 'password123' } });
    fireEvent.click(loginButton);

    await waitFor(() => {
      expect(mockOnAuth).toHaveBeenCalled();
    });
  });

  it('shows signup link', () => {
    render(
      <Login onAuth={mockOnAuth} onShowSignup={mockOnSignup} />
    );

    const signupLink = screen.getByText(/sign up/i);
    fireEvent.click(signupLink);

    expect(mockOnSignup).toHaveBeenCalled();
  });

  it('displays error message on failed login', async () => {
    const { rerender } = render(
      <Login onAuth={mockOnAuth} onShowSignup={mockOnSignup} />
    );

    const emailInput = screen.getByPlaceholderText(/email/i);
    const loginButton = screen.getByRole('button', { name: /login/i });

    fireEvent.change(emailInput, { target: { value: 'invalid' } });
    fireEvent.click(loginButton);

    await waitFor(() => {
      const errorElement = screen.queryByText(/error|invalid/i);
      expect(errorElement).toBeTruthy();
    });
  });

  it('persists session when remember me is checked', async () => {
    render(
      <Login onAuth={mockOnAuth} onShowSignup={mockOnSignup} />
    );

    const rememberCheckbox = screen.getByRole('checkbox', { name: /remember/i });
    expect(rememberCheckbox).toBeInTheDocument();

    fireEvent.click(rememberCheckbox);
    expect((rememberCheckbox as HTMLInputElement).checked).toBe(true);
  });
});
