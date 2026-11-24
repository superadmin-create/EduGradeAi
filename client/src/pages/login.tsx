import { useState } from "react";
import { useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation } from "@tanstack/react-query";
import { z } from "zod";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { GraduationCap, Loader2, KeyRound } from "lucide-react";

const loginSchema = z.object({
  collegeCode: z.string().min(1, "College code is required"),
  username: z.string().min(1, "Username is required"),
  password: z.string().min(1, "Password is required"),
});

type LoginFormData = z.infer<typeof loginSchema>;

interface LoginProps {
  onLoginSuccess: () => void;
}

export default function Login({ onLoginSuccess }: LoginProps) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [resetDialogOpen, setResetDialogOpen] = useState(false);

  const form = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      collegeCode: "",
      username: "",
      password: "",
    },
  });

  const loginMutation = useMutation({
    mutationFn: async (data: LoginFormData) => {
      const response = await apiRequest("POST", "/api/auth/login", data);
      return response.json();
    },
    onSuccess: (data) => {
      toast({
        title: "Welcome!",
        description: `Logged in as ${data.user.name} from ${data.college.name}`,
      });
      onLoginSuccess();
      setLocation("/");
    },
    onError: (error: Error) => {
      toast({
        title: "Login Failed",
        description: error.message || "Invalid credentials. Please try again.",
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: LoginFormData) => {
    loginMutation.mutate(data);
  };

  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden bg-background px-4 py-8 sm:px-6">
      <div className="pointer-events-none absolute inset-0 opacity-60" aria-hidden="true" style={{ backgroundImage: "radial-gradient(circle at 14% 16%, color-mix(in srgb, var(--accent) 11%, transparent), transparent 30%), radial-gradient(circle at 88% 82%, color-mix(in srgb, var(--primary) 9%, transparent), transparent 32%)" }} />
      <div className="relative grid w-full max-w-5xl overflow-hidden rounded-2xl border border-border bg-card shadow-xl md:min-h-[590px] md:grid-cols-[0.9fr_1.1fr]">
        <aside className="relative hidden flex-col justify-between overflow-hidden bg-primary p-10 text-primary-foreground md:flex lg:p-12">
          <div className="absolute -right-24 -top-28 h-80 w-80 rounded-full border border-white/10" aria-hidden="true" />
          <div className="absolute -right-8 -top-12 h-48 w-48 rounded-full border border-white/10" aria-hidden="true" />
          <div className="relative flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10">
              <GraduationCap className="h-5 w-5" />
            </div>
            <span className="font-display text-sm font-bold tracking-tight">AI Assignment Grader</span>
          </div>
          <div className="relative max-w-sm py-10">
            <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.2em] text-primary-foreground/65">For the work that matters</p>
            <h1 className="font-display text-4xl font-bold leading-[1.12] tracking-tight lg:text-[42px]">More time for teaching.<br /><span className="text-sidebar-primary">A clearer view</span> of every submission.</h1>
            <p className="mt-5 max-w-xs text-sm leading-6 text-primary-foreground/75">Your college’s home for assignments, student work, and thoughtful grading review.</p>
          </div>
          <p className="relative text-xs text-primary-foreground/55">A focused workspace for your faculty team.</p>
        </aside>
        <div className="flex items-center justify-center p-6 sm:p-10 lg:p-14">
        <Card className="w-full max-w-md border-0 bg-transparent shadow-none">
        <CardHeader className="space-y-4 px-0 text-left">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-secondary text-primary md:hidden">
            <GraduationCap className="h-6 w-6" />
          </div>
          <div>
            <CardTitle className="font-display text-2xl font-bold tracking-tight sm:text-[28px]">Welcome back</CardTitle>
            <CardDescription className="mt-2 text-sm leading-6">
              Sign in to access your college’s grading workspace.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="collegeCode"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>College Code</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Enter your college code (e.g., SXCA)"
                        {...field}
                        data-testid="input-college-code"
                         className="h-11 bg-background"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="username"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Username</FormLabel>
                    <FormControl>
                      <Input
                        placeholder="Enter your username"
                        {...field}
                        data-testid="input-username"
                         className="h-11 bg-background"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Password</FormLabel>
                    <FormControl>
                      <Input
                        type="password"
                        placeholder="Enter your password"
                        {...field}
                        data-testid="input-password"
                         className="h-11 bg-background"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button
                type="submit"
                className="h-12 w-full text-sm font-semibold shadow-sm"
                disabled={loginMutation.isPending}
                data-testid="button-login"
              >
                {loginMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  "Sign In"
                )}
              </Button>
            </form>
          </Form>
          <div className="mt-6 text-center space-y-3">
            <Dialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
              <DialogTrigger asChild>
                <Button 
                  variant="link" 
                  className="text-primary p-0 h-auto"
                  data-testid="button-forgot-password"
                >
                  <KeyRound className="w-4 h-4 mr-1" />
                  Forgot Password?
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">
                    <KeyRound className="w-5 h-5" />
                    Reset Password
                  </DialogTitle>
                  <DialogDescription>
                    To reset your password, please contact your system administrator.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-4">
                  <div className="bg-muted p-4 rounded-lg space-y-2">
                    <p className="text-sm font-medium">Contact Information:</p>
                    <p className="text-sm text-muted-foreground">
                      Please reach out to the main administrator (Leapup) to request a password reset for your account.
                    </p>
                    <p className="text-sm text-muted-foreground">
                      When contacting support, please provide:
                    </p>
                    <ul className="text-sm text-muted-foreground list-disc list-inside ml-2">
                      <li>Your college code</li>
                      <li>Your username</li>
                      <li>Proof of identity</li>
                    </ul>
                  </div>
                  <Button 
                    className="w-full" 
                    onClick={() => setResetDialogOpen(false)}
                    data-testid="button-close-reset-dialog"
                  >
                    Close
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
            <p className="text-sm text-muted-foreground">
              Contact your administrator for login credentials
            </p>
          </div>
        </CardContent>
      </Card>
        </div>
      </div>
    </div>
  );
}
